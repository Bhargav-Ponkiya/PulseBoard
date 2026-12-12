import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { HealthRegistry, REDIS_CLIENT } from '@app/common';
import { EventPublisher } from '@app/rabbitmq';
import { SchedulerService } from '../scheduler.service';

@Injectable()
export class PollerHealthChecks implements OnModuleInit {
  constructor(
    private readonly registry: HealthRegistry,
    private readonly publisher: EventPublisher,
    private readonly scheduler: SchedulerService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Registers the poller's dependency checks. */
  onModuleInit(): void {
    this.registry.register('redis', async () => {
      await this.redis.ping();
    });
    this.registry.register('rabbitmq', async () => {
      if (!this.publisher.isConnected()) throw new Error('not connected');
    });
    this.registry.register('monitors-loaded', async () => {
      if (!this.scheduler.isSynced())
        throw new Error('monitor list not loaded from the API gateway yet');
    });
  }
}
