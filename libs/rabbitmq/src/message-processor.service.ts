import {
  AmqpConnection,
  MessageHandlerErrorBehavior,
  RabbitHandlerConfig,
} from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConsumeMessage } from 'amqplib';
import { CORRELATION_HEADER, runWithCorrelation } from '@app/common';
import {
  EventEnvelope,
  EventType,
  PoisonMessageError,
  parseEnvelope,
} from '@app/contracts';
import {
  DLQ_ROUTING_KEY,
  EXCHANGES,
  QueueDefinition,
  queueConsumer,
  RETRY_BACKOFF_MS,
  WORK_QUEUE_OPTIONS,
} from './rabbitmq.constants';
import { SelfReporter } from './self-reporter.service';

const ATTEMPT_HEADER = 'x-attempt';

/** Subscription options for `@RabbitSubscribe` that match the declared topology. */
export function subscribeTo(
  queue: QueueDefinition,
): Pick<
  RabbitHandlerConfig,
  | 'exchange'
  | 'routingKey'
  | 'queue'
  | 'queueOptions'
  | 'allowNonJsonMessages'
  | 'errorBehavior'
  | 'connection'
> {
  return {
    // Bind the handler to its own service's connection, so that several
    // services in one process never consume each other's queues.
    connection: queueConsumer(queue.name),
    exchange: queue.exchange,
    routingKey:
      queue.exchange === EXCHANGES.CONFIG ? '' : [...queue.routingKeys],
    queue: queue.name,
    queueOptions: { ...WORK_QUEUE_OPTIONS },
    // Non-JSON bodies reach the handler as strings and are dead-lettered as poison.
    allowNonJsonMessages: true,
    errorBehavior: MessageHandlerErrorBehavior.NACK,
  };
}

/** Outcome of one delivery, useful for logs and tests. */
export type ProcessOutcome = 'processed' | 'retry_scheduled' | 'dead_lettered';

/**
 * Wraps every consumer with the same delivery guarantees:
 * - the envelope and payload are validated against the shared contract;
 * - the correlation id is restored for logs and onward publishes;
 * - on failure the message is re-published to `<queue>.retry` with backoff
 *   (1s, 5s, 15s, 60s) and then parked in the DLQ with the error attached;
 * - invalid messages go to the DLQ immediately (retrying cannot fix them).
 * The handler returns normally in every case, so the original delivery is
 * acked only after the retry/DLQ copy has been confirmed by the broker.
 * Handlers must be idempotent (all PulseBoard handlers use unique keys).
 */
@Injectable()
export class MessageProcessor {
  private readonly logger = new Logger(MessageProcessor.name);

  constructor(
    private readonly amqp: AmqpConnection,
    private readonly self: SelfReporter,
  ) {}

  /** Validates, runs and (on failure) retries or dead-letters one delivery. */
  async process<T extends EventType>(
    queue: QueueDefinition,
    raw: unknown,
    amqpMsg: ConsumeMessage | undefined,
    handler: (envelope: EventEnvelope<T>) => Promise<void>,
  ): Promise<ProcessOutcome> {
    const attempt = this.attemptOf(amqpMsg);
    let envelope: EventEnvelope<T>;
    try {
      envelope = parseEnvelope(queue.routingKeys as unknown as T[], raw);
    } catch (error) {
      await this.deadLetter(queue, raw, amqpMsg, error, attempt);
      return 'dead_lettered';
    }

    return runWithCorrelation(envelope.correlationId, async () => {
      try {
        await handler(envelope);
        return 'processed' as const;
      } catch (error) {
        if (
          error instanceof PoisonMessageError ||
          attempt >= queue.maxAttempts
        ) {
          await this.deadLetter(queue, raw, amqpMsg, error, attempt);
          return 'dead_lettered' as const;
        }
        const delay =
          RETRY_BACKOFF_MS[Math.min(attempt - 1, RETRY_BACKOFF_MS.length - 1)];
        this.logger.warn(
          `${queue.name}: ${envelope.type} ${envelope.id} failed (attempt ${attempt}/${queue.maxAttempts}), retrying in ${delay}ms: ${this.describe(error)}`,
        );
        await this.amqp.publish(EXCHANGES.RETRY, queue.name, raw, {
          persistent: true,
          expiration: String(delay),
          messageId: envelope.id,
          correlationId: envelope.correlationId,
          type: envelope.type,
          headers: {
            ...(amqpMsg?.properties.headers ?? {}),
            [ATTEMPT_HEADER]: attempt + 1,
            [CORRELATION_HEADER]: envelope.correlationId,
            'x-last-error': this.describe(error).slice(0, 500),
          },
        });
        return 'retry_scheduled' as const;
      }
    });
  }

  private attemptOf(amqpMsg: ConsumeMessage | undefined): number {
    const value: unknown = amqpMsg?.properties.headers?.[ATTEMPT_HEADER];
    const attempt = typeof value === 'number' ? value : Number(value);
    return Number.isInteger(attempt) && attempt > 0 ? attempt : 1;
  }

  private async deadLetter(
    queue: QueueDefinition,
    raw: unknown,
    amqpMsg: ConsumeMessage | undefined,
    error: unknown,
    attempt: number,
  ): Promise<void> {
    const reason = this.describe(error);
    const original = amqpMsg?.properties as
      | { messageId?: string; correlationId?: string; type?: string }
      | undefined;
    this.logger.error(
      `${queue.name}: message dead-lettered after ${attempt} attempt(s): ${reason}`,
    );
    this.self.reportDeadLetter(queue.name, reason, raw);
    await this.amqp.publish(EXCHANGES.DLX, DLQ_ROUTING_KEY, raw ?? null, {
      persistent: true,
      messageId: original?.messageId,
      correlationId: original?.correlationId,
      type: original?.type,
      headers: {
        ...(amqpMsg?.properties.headers ?? {}),
        'x-original-queue': queue.name,
        'x-dead-letter-reason': reason.slice(0, 1000),
        'x-attempts': attempt,
        'x-dead-lettered-at': new Date().toISOString(),
      },
    });
  }

  private describe(error: unknown): string {
    return error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error);
  }
}
