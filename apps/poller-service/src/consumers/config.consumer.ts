import { RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable } from '@nestjs/common';
import { ConsumeMessage } from 'amqplib';
import { MessageProcessor, QUEUES, subscribeTo } from '@app/rabbitmq';
import { SchedulerService } from '../scheduler.service';

/** Applies monitor create/update/delete/check-now messages from the API gateway. */
@Injectable()
export class ConfigConsumer {
  constructor(
    private readonly processor: MessageProcessor,
    private readonly scheduler: SchedulerService,
  ) {}

  /** Handles one monitor.config_changed message. */
  @RabbitSubscribe(subscribeTo(QUEUES.POLLER_CONFIG))
  async onConfigChanged(
    message: unknown,
    amqpMsg: ConsumeMessage,
  ): Promise<void> {
    await this.processor.process<'monitor.config_changed'>(
      QUEUES.POLLER_CONFIG,
      message,
      amqpMsg,
      async (event) => {
        const change = event.payload;
        if (change.action === 'delete') {
          this.scheduler.remove(change.monitorId);
        } else if (change.action === 'check_now') {
          await this.scheduler.checkNow(change.monitor);
        } else {
          this.scheduler.upsert(change.monitor);
        }
      },
    );
  }
}
