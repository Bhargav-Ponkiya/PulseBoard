import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AlertGate, HealthModule, RedisModule } from '@app/common';
import { pollerEnv, validateEnv } from '@app/config';
import { LoggerModule } from '@app/logger';
import { RabbitMQModule } from '@app/rabbitmq';
import { ConfigConsumer } from './consumers/config.consumer';
import { PollerHealthChecks } from './health/poller-health.checks';
import { PollerService } from './poller.service';
import { SchedulerService } from './scheduler.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv(pollerEnv, 'poller-service'),
    }),
    LoggerModule,
    RedisModule,
    RabbitMQModule.forService('poller-service'),
    HealthModule.forService('poller-service'),
  ],
  providers: [
    AlertGate,
    PollerService,
    SchedulerService,
    ConfigConsumer,
    PollerHealthChecks,
  ],
})
export class PollerModule {}
