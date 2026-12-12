import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import Redis from 'ioredis';
import { Connection } from 'mongoose';
import { DataSource } from 'typeorm';
import { HealthRegistry, REDIS_CLIENT } from '@app/common';
import { EventPublisher } from '@app/rabbitmq';

@Injectable()
export class AlertHealthChecks implements OnModuleInit {
  constructor(
    private readonly registry: HealthRegistry,
    private readonly publisher: EventPublisher,
    private readonly dataSource: DataSource,
    @InjectConnection() private readonly mongo: Connection,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Registers the alert service's dependency checks. */
  onModuleInit(): void {
    this.registry.register('postgres', async () => {
      await this.dataSource.query('SELECT 1');
    });
    this.registry.register('mongodb', async () => {
      const db = this.mongo.db;
      if (!db) throw new Error('not connected');
      await db.admin().ping();
    });
    this.registry.register('redis', async () => {
      await this.redis.ping();
    });
    this.registry.register('rabbitmq', async () => {
      if (!this.publisher.isConnected()) throw new Error('not connected');
    });
  }
}
