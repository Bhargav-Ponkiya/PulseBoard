import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '@app/ai';
import {
  AlertGate,
  HealthModule,
  LivePublisher,
  RedisModule,
} from '@app/common';
import { alertEnv, validateEnv } from '@app/config';
import {
  AlertChannel,
  Commit,
  DatabaseModule,
  ErrorSignature,
  ErrorSignatureSchema,
  Incident,
  IncidentEvent,
  Log,
  LogSchema,
  Monitor,
  Project,
} from '@app/database';
import { LoggerModule } from '@app/logger';
import { RabbitMQModule } from '@app/rabbitmq';
import { IncidentConsumers } from './consumers/incident.consumers';
import { CommitCorrelationService } from './correlation/commit-correlation.service';
import { GithubClient } from './correlation/github.client';
import { SimilarityService } from './correlation/similarity.service';
import { AlertHealthChecks } from './health/alert-health.checks';
import { ActiveIncidentRegistry } from './incidents/active-incident.registry';
import { EvidenceService } from './incidents/evidence.service';
import { IncidentPipeline } from './incidents/incident-pipeline.service';
import { ResolutionService } from './incidents/resolution.service';
import { TimelineService } from './incidents/timeline.service';
import { NotifierService } from './notify/notifier.service';
import { RcaService } from './rca/rca.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv(alertEnv, 'alert-service'),
    }),
    LoggerModule,
    RedisModule,
    DatabaseModule,
    TypeOrmModule.forFeature([
      Incident,
      IncidentEvent,
      Project,
      Monitor,
      Commit,
      AlertChannel,
    ]),
    MongooseModule.forFeature([
      { name: Log.name, schema: LogSchema },
      { name: ErrorSignature.name, schema: ErrorSignatureSchema },
    ]),
    RabbitMQModule.forService('alert-service'),
    AiModule,
    HealthModule.forService('alert-service'),
  ],
  providers: [
    AlertGate,
    LivePublisher,
    ActiveIncidentRegistry,
    TimelineService,
    EvidenceService,
    GithubClient,
    CommitCorrelationService,
    SimilarityService,
    NotifierService,
    IncidentPipeline,
    RcaService,
    ResolutionService,
    IncidentConsumers,
    AlertHealthChecks,
  ],
})
export class AlertModule {}
