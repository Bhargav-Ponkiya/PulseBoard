import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { CORRELATION_HEADER, getCorrelationId } from '@app/common';
import {
  EventInput,
  EventType,
  OutgoingEnvelope,
  createEnvelope,
} from '@app/contracts';
import { EVENT_EXCHANGE, ROUTING_KEYS } from './rabbitmq.constants';

export interface PublishOptions {
  /** Reuse a known id so a retried publish stays idempotent downstream. */
  id?: string;
  correlationId?: string;
}

@Injectable()
export class EventPublisher {
  private readonly logger = new Logger(EventPublisher.name);
  private serviceName = process.title || 'pulseboard';

  constructor(private readonly amqp: AmqpConnection) {}

  /** Sets the service name stamped on every envelope this process publishes. */
  setSource(serviceName: string): void {
    this.serviceName = serviceName;
  }

  /** Service name stamped on published envelopes. */
  get source(): string {
    return this.serviceName;
  }

  /**
   * Publishes a persistent event and waits for the broker's confirm. The
   * correlation id defaults to the one of the current request or message.
   */
  async publish<T extends EventType>(
    type: T,
    payload: EventInput<T>,
    options: PublishOptions = {},
  ): Promise<OutgoingEnvelope<T>> {
    const envelope = createEnvelope(type, payload, {
      id: options.id,
      correlationId: options.correlationId ?? getCorrelationId(),
      source: this.serviceName,
    });
    await this.amqp.publish(
      EVENT_EXCHANGE[type],
      ROUTING_KEYS[type],
      envelope,
      {
        persistent: true,
        messageId: envelope.id,
        correlationId: envelope.correlationId,
        type,
        timestamp: Math.floor(Date.now() / 1000),
        headers: { [CORRELATION_HEADER]: envelope.correlationId },
      },
    );
    this.logger.debug(`Published ${type} ${envelope.id}`);
    return envelope;
  }

  /** True while the AMQP connection is up. */
  isConnected(): boolean {
    return this.amqp.connected;
  }
}
