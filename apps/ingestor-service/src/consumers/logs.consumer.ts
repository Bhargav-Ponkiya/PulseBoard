import { RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConsumeMessage } from 'amqplib';
import { Model, mongo } from 'mongoose';
import { LivePublisher } from '@app/common';
import { EventEnvelope, fingerprintMessage } from '@app/contracts';
import { Log } from '@app/database';
import { MessageProcessor, QUEUES, subscribeTo } from '@app/rabbitmq';
import { ErrorRateEvaluator } from '../signals/error-rate.evaluator';
import { ProjectSettingsCache } from '../signals/project-settings.cache';
import { SignatureService } from '../signals/signature.service';

const ERROR_LEVELS = new Set(['error', 'fatal']);
const LIVE_LINES_PER_BATCH = 50;

/**
 * Stores log batches and feeds error lines to grouping and alerting.
 * Idempotent: each line has a unique ingestId (`<eventId>:<index>`), and the
 * alert evaluation is recorded per event id, so a redelivered batch changes nothing.
 */
@Injectable()
export class LogsConsumer {
  private readonly logger = new Logger(LogsConsumer.name);

  constructor(
    private readonly processor: MessageProcessor,
    @InjectModel(Log.name) private readonly logs: Model<Log>,
    private readonly signatures: SignatureService,
    private readonly evaluator: ErrorRateEvaluator,
    private readonly settings: ProjectSettingsCache,
    private readonly live: LivePublisher,
  ) {}

  /** Handles one log.received batch. */
  @RabbitSubscribe(subscribeTo(QUEUES.INGESTOR_LOGS))
  async onLogs(message: unknown, amqpMsg: ConsumeMessage): Promise<void> {
    await this.processor.process<'log.received'>(
      QUEUES.INGESTOR_LOGS,
      message,
      amqpMsg,
      (event) => this.handle(event),
    );
  }

  private async handle(event: EventEnvelope<'log.received'>): Promise<void> {
    const { projectId, logs } = event.payload;
    if (!(await this.settings.get(projectId)).exists) {
      this.logger.warn(
        `Dropping ${logs.length} log(s) for unknown project ${projectId}`,
      );
      return;
    }
    const docs = logs.map((log, index) => ({
      ingestId: `${event.id}:${index}`,
      projectId,
      service: log.service,
      level: log.level,
      message: log.message,
      fingerprint: fingerprintMessage(log.service, log.message),
      metadata: log.metadata,
      traceId: log.traceId,
      correlationId: event.correlationId,
      timestamp: log.timestamp,
    }));

    try {
      await this.logs.insertMany(docs, { ordered: false });
    } catch (error) {
      if (!isOnlyDuplicateKeyErrors(error)) throw error;
    }

    await this.live.publish(projectId, {
      type: 'LOGS',
      logs: docs.slice(-LIVE_LINES_PER_BATCH).map((d) => ({
        id: d.ingestId,
        service: d.service,
        level: d.level,
        message: d.message.slice(0, 500),
        fingerprint: d.fingerprint,
        timestamp: d.timestamp.toISOString(),
      })),
    });

    const errors = docs.filter((d) => ERROR_LEVELS.has(d.level));
    if (errors.length === 0) return;
    await this.signatures.record(projectId, errors);

    const byService = new Map<string, typeof errors>();
    for (const e of errors)
      byService.set(e.service, [...(byService.get(e.service) ?? []), e]);
    for (const [service, serviceErrors] of byService) {
      const counts = new Map<string, number>();
      for (const e of serviceErrors)
        counts.set(e.fingerprint, (counts.get(e.fingerprint) ?? 0) + 1);
      const [topFingerprint] = [...counts.entries()].sort(
        (a, b) => b[1] - a[1],
      )[0];
      const sample =
        serviceErrors.find((e) => e.fingerprint === topFingerprint) ??
        serviceErrors[0];
      await this.evaluator.evaluate(event.id, {
        projectId,
        service,
        errorCount: serviceErrors.length,
        topFingerprint,
        sampleMessage: sample.message,
      });
    }
  }
}

/** True when a bulk insert failed only because some documents already existed (redelivery). */
function isOnlyDuplicateKeyErrors(error: unknown): boolean {
  if (!(error instanceof mongo.MongoBulkWriteError)) return false;
  const writeErrors: mongo.WriteError[] = Array.isArray(error.writeErrors)
    ? (error.writeErrors as mongo.WriteError[])
    : [error.writeErrors as mongo.WriteError];
  return writeErrors.length > 0 && writeErrors.every((e) => e.code === 11000);
}
