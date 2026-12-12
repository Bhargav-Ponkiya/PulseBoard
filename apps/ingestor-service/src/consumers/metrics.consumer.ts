import { RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { ConsumeMessage } from 'amqplib';
import { Model, mongo } from 'mongoose';
import { Repository } from 'typeorm';
import { LivePublisher } from '@app/common';
import { EventEnvelope } from '@app/contracts';
import { Metric, Monitor, MonitorStatus } from '@app/database';
import { MessageProcessor, QUEUES, subscribeTo } from '@app/rabbitmq';

/**
 * Stores uptime check results in MongoDB (7-day TTL) and streams them live.
 * Postgres is written only when a monitor changes state, so the free Postgres
 * compute can scale to zero between changes.
 */
@Injectable()
export class MetricsConsumer {
  private readonly lastStatus = new Map<string, MonitorStatus>();

  constructor(
    private readonly processor: MessageProcessor,
    @InjectModel(Metric.name) private readonly metrics: Model<Metric>,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    private readonly live: LivePublisher,
  ) {}

  /** Handles one metric.recorded event. */
  @RabbitSubscribe(subscribeTo(QUEUES.INGESTOR_METRICS))
  async onMetric(message: unknown, amqpMsg: ConsumeMessage): Promise<void> {
    await this.processor.process<'metric.recorded'>(
      QUEUES.INGESTOR_METRICS,
      message,
      amqpMsg,
      (event) => this.handle(event),
    );
  }

  private async handle(event: EventEnvelope<'metric.recorded'>): Promise<void> {
    const m = event.payload;
    try {
      await this.metrics.create({
        eventId: event.id,
        monitorId: m.monitorId,
        projectId: m.projectId,
        service: m.service,
        status: m.status,
        statusCode: m.statusCode,
        latencyMs: m.latencyMs,
        errorCode: m.errorCode,
        timestamp: m.checkedAt,
      });
    } catch (error) {
      if (!(error instanceof mongo.MongoServerError && error.code === 11000))
        throw error;
      return; // already stored: redelivery
    }

    const status = m.status === 'UP' ? MonitorStatus.UP : MonitorStatus.DOWN;
    let previous = this.lastStatus.get(m.monitorId);
    if (previous === undefined) {
      const row = await this.monitors.findOne({
        where: { id: m.monitorId },
        select: { id: true, currentStatus: true },
      });
      if (!row) return; // monitor deleted meanwhile
      previous = row.currentStatus;
    }
    if (previous !== status) {
      await this.monitors.update(
        { id: m.monitorId },
        {
          currentStatus: status,
          lastCheckedAt: m.checkedAt,
          lastLatencyMs: m.latencyMs,
        },
      );
    }
    this.lastStatus.set(m.monitorId, status);

    await this.live.publish(m.projectId, {
      type: 'METRIC',
      monitorId: m.monitorId,
      service: m.service,
      status: m.status,
      latencyMs: m.latencyMs,
      statusCode: m.statusCode,
      checkedAt: m.checkedAt.toISOString(),
    });
  }
}
