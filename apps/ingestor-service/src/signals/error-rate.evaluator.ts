import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import { AlertGate, LivePublisher, REDIS_CLIENT } from '@app/common';
import { EventPublisher } from '@app/rabbitmq';
import { ProjectSettingsCache } from './project-settings.cache';

export interface ErrorBurst {
  projectId: string;
  service: string;
  errorCount: number;
  topFingerprint: string;
  sampleMessage: string;
}

/**
 * Number of alerts produced when `added` errors arrive and the rolling count
 * moves from `total - added` to `total`: one alert per error at or above the
 * threshold. Exported for unit tests.
 */
export function alertsForBurst(
  total: number,
  added: number,
  threshold: number,
): number {
  const before = total - added;
  return Math.max(0, total - Math.max(before, threshold - 1));
}

/**
 * Id of the incident trigger that a log batch may raise. Deterministic, so a
 * batch redelivered after a crash re-publishes the same trigger (consumers
 * drop duplicates by id) instead of losing it.
 */
export function triggerIdFor(eventId: string, service: string): string {
  const hex = createHash('sha1').update(`${eventId}:${service}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const errorKeys = {
  bucket: (projectId: string, service: string, bucket: number) =>
    `errrate:${projectId}:${service}:${bucket}`,
  lastError: (projectId: string, service: string) =>
    `errors:last:${projectId}:${service}`,
  evaluated: (eventId: string, service: string) =>
    `alerteval:${eventId}:${service}`,
};

/**
 * Turns error logs into alerts: counts errors per project + service over an
 * approximate sliding window (current + previous fixed bucket) and, once the
 * project's threshold is crossed, either opens an incident (first alert) or
 * records the alert as a suppressed duplicate.
 */
@Injectable()
export class ErrorRateEvaluator {
  private readonly logger = new Logger(ErrorRateEvaluator.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly settings: ProjectSettingsCache,
    private readonly gate: AlertGate,
    private readonly publisher: EventPublisher,
    private readonly live: LivePublisher,
    private readonly config: ConfigService,
  ) {}

  /**
   * Evaluates one batch's errors for one service. Safe to call again for a
   * redelivered batch: `alerteval:*` is 'counted' once the errors are in the
   * window and 'done' once every publish was confirmed, so a crash in between
   * resumes at the alert decision without counting the errors twice.
   */
  async evaluate(eventId: string, burst: ErrorBurst): Promise<void> {
    const settings = await this.settings.get(burst.projectId);
    if (!settings.exists) return;
    const window = settings.windowSeconds;
    const bucket = Math.floor(Date.now() / 1000 / window);
    const currentKey = errorKeys.bucket(burst.projectId, burst.service, bucket);
    const previousKey = errorKeys.bucket(
      burst.projectId,
      burst.service,
      bucket - 1,
    );
    const quietSeconds =
      (this.config.get<number>('INCIDENT_QUIET_MINUTES') ?? 10) * 60;

    const evaluatedKey = errorKeys.evaluated(eventId, burst.service);
    const results = await this.redis
      .multi()
      .set(evaluatedKey, 'counted', 'EX', 3600, 'NX')
      .incrby(currentKey, burst.errorCount)
      .expire(currentKey, window * 2)
      .get(previousKey)
      .set(
        errorKeys.lastError(burst.projectId, burst.service),
        new Date().toISOString(),
        'EX',
        quietSeconds,
      )
      .exec();
    if (!results) throw new Error('Redis transaction aborted');
    const resumed = results[0][1] !== 'OK';
    let current = Number(results[1][1]);
    if (resumed) {
      // Redelivered batch: its errors are already in the window.
      current = await this.redis.decrby(currentKey, burst.errorCount);
      if ((await this.redis.get(evaluatedKey)) === 'done') return;
    }
    const total = current + Number(results[3][1] ?? 0);
    const alerts = alertsForBurst(total, burst.errorCount, settings.threshold);
    if (alerts > 0)
      await this.raise(burst, {
        triggerId: triggerIdFor(eventId, burst.service),
        alerts,
        total,
        window,
        threshold: settings.threshold,
        resumed,
      });
    await this.redis.set(evaluatedKey, 'done', 'EX', 3600);
  }

  /** Opens an incident or records the alerts as suppressed duplicates. */
  private async raise(
    burst: ErrorBurst,
    alert: {
      triggerId: string;
      alerts: number;
      total: number;
      window: number;
      threshold: number;
      resumed: boolean;
    },
  ): Promise<void> {
    const { triggerId, total, window, threshold } = alert;
    const decision =
      (alert.resumed
        ? await this.gate.resume(burst.projectId, burst.service, triggerId)
        : null) ??
      (await this.gate.evaluate(
        burst.projectId,
        burst.service,
        triggerId,
        alert.alerts,
      ));
    if (decision.opened) {
      this.logger.warn(
        `${burst.service}: ${total} errors in ~${window}s (threshold ${threshold}); opening incident`,
      );
      await this.publisher.publish(
        'incident.triggered',
        {
          projectId: burst.projectId,
          service: burst.service,
          source: 'error_rate',
          monitorId: null,
          startedAt: new Date(),
          signal: {
            errorCount: total,
            windowSeconds: window,
            threshold,
            topFingerprint: burst.topFingerprint,
            sampleMessage: burst.sampleMessage.slice(0, 4000),
            errorCode: null,
          },
        },
        { id: triggerId },
      );
    }
    if (decision.suppressedCount > 0 && decision.triggerEventId) {
      await this.publisher.publish('incident.alert_suppressed', {
        projectId: burst.projectId,
        service: burst.service,
        suppressedCount: decision.suppressedCount,
        triggerEventId: decision.triggerEventId,
        source: 'error_rate',
        at: new Date(),
      });
      await this.live.publish(burst.projectId, {
        type: 'ALERT_SUPPRESSED',
        incidentId: null,
        service: burst.service,
        suppressedCount: decision.suppressedCount,
      });
    }
  }
}
