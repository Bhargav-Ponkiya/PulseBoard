import { RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable } from '@nestjs/common';
import { ConsumeMessage } from 'amqplib';
import { MessageProcessor, QUEUES, subscribeTo } from '@app/rabbitmq';
import { IncidentPipeline } from '../incidents/incident-pipeline.service';
import { ResolutionService } from '../incidents/resolution.service';
import { RcaService } from '../rca/rca.service';

/** RabbitMQ entry points of the alert service. All handlers are idempotent. */
@Injectable()
export class IncidentConsumers {
  constructor(
    private readonly processor: MessageProcessor,
    private readonly pipeline: IncidentPipeline,
    private readonly rca: RcaService,
    private readonly resolution: ResolutionService,
  ) {}

  /** incident.triggered and incident.alert_suppressed. */
  @RabbitSubscribe(subscribeTo(QUEUES.ALERTER_INCIDENTS))
  async onIncident(message: unknown, amqpMsg: ConsumeMessage): Promise<void> {
    await this.processor.process<
      'incident.triggered' | 'incident.alert_suppressed'
    >(QUEUES.ALERTER_INCIDENTS, message, amqpMsg, async (event) => {
      if (event.type === 'incident.triggered') {
        await this.pipeline.open(
          event as Parameters<IncidentPipeline['open']>[0],
        );
      } else {
        await this.pipeline.recordSuppressed(
          event as Parameters<IncidentPipeline['recordSuppressed']>[0],
        );
      }
    });
  }

  /** incident.rca_requested. */
  @RabbitSubscribe(subscribeTo(QUEUES.ALERTER_RCA))
  async onRcaRequested(
    message: unknown,
    amqpMsg: ConsumeMessage,
  ): Promise<void> {
    await this.processor.process<'incident.rca_requested'>(
      QUEUES.ALERTER_RCA,
      message,
      amqpMsg,
      (event) => this.rca.generate(event),
    );
  }

  /** incident.resolved. */
  @RabbitSubscribe(subscribeTo(QUEUES.ALERTER_RESOLVED))
  async onResolved(message: unknown, amqpMsg: ConsumeMessage): Promise<void> {
    await this.processor.process<'incident.resolved'>(
      QUEUES.ALERTER_RESOLVED,
      message,
      amqpMsg,
      (event) => this.resolution.onResolved(event),
    );
  }
}
