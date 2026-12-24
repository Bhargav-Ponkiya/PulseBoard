import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import { randomUUID } from 'crypto';
import {
  AlertGate,
  assertPublicRedirect,
  createSafeLookup,
  runWithCorrelation,
  UnsafeUrlError,
} from '@app/common';
import { EventInput, MonitorConfig } from '@app/contracts';
import { EventPublisher } from '@app/rabbitmq';

export interface CheckResult {
  status: 'UP' | 'DOWN';
  statusCode: number;
  latencyMs: number;
  errorCode: string | null;
}

/** Consecutive failed checks before a monitor is considered down (avoids paging on one blip). */
export const FAILURES_BEFORE_DOWN = 2;

@Injectable()
export class PollerService {
  private readonly logger = new Logger(PollerService.name);
  /** Last known state per monitor. One poller instance owns all monitors. */
  private readonly state = new Map<
    string,
    { status: 'UP' | 'DOWN' | 'PENDING'; failures: number }
  >();
  private readonly lookup: ReturnType<typeof createSafeLookup>;
  private readonly allowPrivate: boolean;

  constructor(
    private readonly publisher: EventPublisher,
    private readonly gate: AlertGate,
    config: ConfigService,
  ) {
    this.allowPrivate =
      config.get<boolean>('ALLOW_PRIVATE_MONITOR_TARGETS') === true;
    this.lookup = createSafeLookup(this.allowPrivate);
  }

  /** Seeds the in-memory state from the database status so restarts do not re-alert. */
  seedState(monitorId: string, status: 'UP' | 'DOWN' | 'PENDING'): void {
    if (!this.state.has(monitorId)) {
      this.state.set(monitorId, {
        status,
        failures: status === 'DOWN' ? FAILURES_BEFORE_DOWN : 0,
      });
    }
  }

  /** Forgets a deleted monitor. */
  forget(monitorId: string): void {
    this.state.delete(monitorId);
  }

  /** Runs one HTTP check, publishes the metric, and raises or resolves an incident on a state change. */
  async check(monitor: MonitorConfig): Promise<CheckResult> {
    const correlationId = randomUUID();
    return runWithCorrelation(correlationId, async () => {
      const result = await this.probe(monitor);
      await this.publisher.publish('metric.recorded', {
        monitorId: monitor.id,
        projectId: monitor.projectId,
        service: monitor.service,
        status: result.status,
        statusCode: result.statusCode,
        latencyMs: result.latencyMs,
        errorCode: result.errorCode,
        checkedAt: new Date(),
      });
      await this.applyTransition(monitor, result);
      return result;
    });
  }

  private async probe(monitor: MonitorConfig): Promise<CheckResult> {
    const started = performance.now();
    try {
      this.assertAllowedHost(monitor.url);
      const response = await axios.get(monitor.url, {
        timeout: monitor.timeoutMs,
        maxRedirects: 3,
        validateStatus: () => true,
        responseType: 'stream',
        lookup: this.lookup,
        beforeRedirect: this.allowPrivate ? undefined : assertPublicRedirect,
        headers: { 'User-Agent': 'PulseBoard-Monitor/2.0 (+uptime check)' },
      });
      // Only the status matters; do not download the body.
      const stream = response.data as NodeJS.ReadableStream & {
        destroy?: () => void;
      };
      stream.destroy?.();
      const latencyMs = Math.round(performance.now() - started);
      const ok = response.status === monitor.expectedStatus;
      return {
        status: ok ? 'UP' : 'DOWN',
        statusCode: response.status,
        latencyMs,
        errorCode: ok ? null : `HTTP_${response.status}`,
      };
    } catch (error) {
      const latencyMs = Math.round(performance.now() - started);
      const code =
        error instanceof AxiosError
          ? (error.code ?? 'REQUEST_FAILED')
          : 'REQUEST_FAILED';
      const errorCode =
        error instanceof UnsafeUrlError ||
        (error instanceof AxiosError && error.cause instanceof UnsafeUrlError)
          ? 'BLOCKED_PRIVATE_ADDRESS'
          : code;
      return {
        status: 'DOWN',
        statusCode: 0,
        latencyMs,
        errorCode: errorCode.slice(0, 64),
      };
    }
  }

  /** Literal-IP targets skip DNS, so they are checked before connecting. */
  private assertAllowedHost(rawUrl: string): void {
    if (!this.allowPrivate)
      assertPublicRedirect({ hostname: new URL(rawUrl).hostname });
  }

  private async applyTransition(
    monitor: MonitorConfig,
    result: CheckResult,
  ): Promise<void> {
    const previous = this.state.get(monitor.id) ?? {
      status: 'PENDING' as const,
      failures: 0,
    };

    if (result.status === 'UP') {
      this.state.set(monitor.id, { status: 'UP', failures: 0 });
      if (previous.status === 'DOWN') {
        this.logger.log(`Monitor ${monitor.name} recovered`);
        await this.publisher.publish('incident.resolved', {
          projectId: monitor.projectId,
          service: monitor.service,
          monitorId: monitor.id,
          reason: 'monitor_recovered',
          resolvedAt: new Date(),
        });
      }
      return;
    }

    const failures = previous.failures + 1;
    const nowDown = failures >= FAILURES_BEFORE_DOWN;
    this.state.set(monitor.id, {
      status: nowDown ? 'DOWN' : previous.status,
      failures,
    });
    if (!nowDown) return;

    const candidateId = randomUUID();
    const decision = await this.gate.evaluate(
      monitor.projectId,
      monitor.service,
      candidateId,
    );
    if (decision.opened) {
      this.logger.warn(
        `Monitor ${monitor.name} is down (${result.errorCode}); opening incident`,
      );
      await this.publishTrigger(
        {
          projectId: monitor.projectId,
          service: monitor.service,
          source: 'monitor',
          monitorId: monitor.id,
          startedAt: new Date(),
          signal: {
            errorCount: failures,
            windowSeconds: monitor.intervalSeconds * failures,
            threshold: FAILURES_BEFORE_DOWN,
            topFingerprint: null,
            sampleMessage: `${monitor.name} (${monitor.url}) returned ${result.errorCode ?? 'an error'}`,
            errorCode: result.errorCode,
          },
        },
        candidateId,
      );
    } else if (decision.triggerEventId) {
      await this.publisher.publish('incident.alert_suppressed', {
        projectId: monitor.projectId,
        service: monitor.service,
        suppressedCount: decision.suppressedCount,
        triggerEventId: decision.triggerEventId,
        source: 'monitor',
        at: new Date(),
      });
    }
  }

  /** Publishes the trigger; frees the gate if that fails, so the next check alerts again. */
  private async publishTrigger(
    payload: EventInput<'incident.triggered'>,
    id: string,
  ): Promise<void> {
    try {
      await this.publisher.publish('incident.triggered', payload, { id });
    } catch (error) {
      await this.gate.release(payload.projectId, payload.service);
      throw error;
    }
  }
}
