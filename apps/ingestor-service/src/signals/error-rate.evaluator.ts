import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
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

  /** Evaluates one batch's errors for one service. Safe to call again for a redelivered batch. */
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

    const results = await this.redis
      .multi()
      .set(errorKeys.evaluated(eventId, burst.service), '1', 'EX', 3600, 'NX')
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
    if (results[0][1] !== 'OK') {
      // Redelivered batch already counted: undo the increment and stop.
      await this.redis.decrby(currentKey, burst.errorCount);
      return;
    }
    const total = Number(results[1][1]) + Number(results[3][1] ?? 0);
    const alerts = alertsForBurst(total, burst.errorCount, settings.threshold);
    if (alerts === 0) return;

    const candidateId = randomUUID();
    const decision = await this.gate.evaluate(
      burst.projectId,
      burst.service,
      candidateId,
      alerts,
    );
    if (decision.opened) {
      this.logger.warn(
        `${burst.service}: ${total} errors in ~${window}s (threshold ${settings.threshold}); opening incident`,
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
            threshold: settings.threshold,
            topFingerprint: burst.topFingerprint,
            sampleMessage: burst.sampleMessage.slice(0, 4000),
            errorCode: null,
          },
        },
        { id: candidateId },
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
