import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '@app/ai';
import {
  AlertGate,
  HealthModule,
  LivePublisher,
  RateLimiter,
  RedisModule,
} from '@app/common';
import { ingestorEnv, validateEnv } from '@app/config';
import {
  Commit,
  DatabaseModule,
  ErrorSignature,
  ErrorSignatureSchema,
  Log,
  LogSchema,
  Metric,
  MetricSchema,
  Monitor,
  Project,
} from '@app/database';
import { LoggerModule } from '@app/logger';
import { RabbitMQModule } from '@app/rabbitmq';
import { LogsConsumer } from './consumers/logs.consumer';
import { MetricsConsumer } from './consumers/metrics.consumer';
import { IngestorHealthChecks } from './health/ingestor-health.checks';
import { ApiKeyGuard } from './ingest/api-key.guard';
import { IngestController } from './ingest/ingest.controller';
import { ErrorRateEvaluator } from './signals/error-rate.evaluator';
import { ProjectSettingsCache } from './signals/project-settings.cache';
import { SignatureService } from './signals/signature.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv(ingestorEnv, 'ingestor-service'),
    }),
    LoggerModule,
    RedisModule,
    DatabaseModule,
    TypeOrmModule.forFeature([Project, Monitor, Commit]),
    MongooseModule.forFeature([
      { name: Log.name, schema: LogSchema },
      { name: Metric.name, schema: MetricSchema },
      { name: ErrorSignature.name, schema: ErrorSignatureSchema },
    ]),
    RabbitMQModule.forService('ingestor-service'),
    AiModule,
    HealthModule.forService('ingestor-service'),
  ],
  controllers: [IngestController],
  providers: [
    AlertGate,
    LivePublisher,
    RateLimiter,
    ApiKeyGuard,
    ProjectSettingsCache,
    SignatureService,
    ErrorRateEvaluator,
    LogsConsumer,
    MetricsConsumer,
    IngestorHealthChecks,
  ],
})
export class IngestorModule {}
