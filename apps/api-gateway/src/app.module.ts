import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '@app/ai';
import {
  AlertGate,
  CryptoService,
  HealthModule,
  JwtGuard,
  LivePublisher,
  RateLimiter,
  RateLimitGuard,
  RedisModule,
} from '@app/common';
import { gatewayEnv, validateEnv } from '@app/config';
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
  McpToken,
  Metric,
  MetricSchema,
  Monitor,
  Project,
  User,
} from '@app/database';
import { LoggerModule } from '@app/logger';
import { RabbitMQModule } from '@app/rabbitmq';
import { AuthModule } from './auth/auth.module';
import { ChannelsController, ChannelsService } from './channels/channels';
import { DemoController } from './demo/demo.controller';
import { DemoScheduler } from './demo/demo.scheduler';
import { DemoService } from './demo/demo.service';
import { IncidentsController, IncidentsService } from './incidents/incidents';
import { IngestProxyController } from './ingest-proxy/ingest-proxy.controller';
import { InternalController } from './internal/internal';
import { LiveController, LiveHub } from './live/live';
import { LogsController, LogsService } from './logs/logs';
import { McpController } from './mcp/mcp.controller';
import { McpToolsService } from './mcp/mcp-tools.service';
import { McpTokensController } from './mcp/mcp-tokens.controller';
import { McpTokensService } from './mcp/mcp-tokens.service';
import { SimilarErrorsService } from './mcp/similar-errors.service';
import { MonitorsController } from './monitors/monitors.controller';
import { MonitorsService } from './monitors/monitors.service';
import { OverviewController, OverviewService } from './overview/overview';
import { ProjectAccessService } from './projects/project-access.service';
import { ProjectsController } from './projects/projects.controller';
import { ProjectsService } from './projects/projects.service';
import { RegionController } from './region/region.controller';
import { GatewayHealthChecks, StatusController } from './status/status';
import {
  GithubWebhookController,
  GithubWebhookService,
} from './webhooks/github-webhook';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv(gatewayEnv, 'api-gateway'),
    }),
    LoggerModule,
    RedisModule,
    DatabaseModule,
    TypeOrmModule.forFeature([
      User,
      Project,
      Monitor,
      Incident,
      IncidentEvent,
      Commit,
      AlertChannel,
      McpToken,
    ]),
    MongooseModule.forFeature([
      { name: Log.name, schema: LogSchema },
      { name: Metric.name, schema: MetricSchema },
      { name: ErrorSignature.name, schema: ErrorSignatureSchema },
    ]),
    RabbitMQModule.forService('api-gateway'),
    AiModule,
    JwtModule.register({}),
    ScheduleModule.forRoot(),
    HealthModule.forService('api-gateway'),
    AuthModule,
  ],
  controllers: [
    ProjectsController,
    MonitorsController,
    ChannelsController,
    IncidentsController,
    LogsController,
    OverviewController,
    LiveController,
    GithubWebhookController,
    DemoController,
    InternalController,
    StatusController,
    IngestProxyController,
    RegionController,
    McpTokensController,
    McpController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    RateLimiter,
    CryptoService,
    AlertGate,
    LivePublisher,
    ProjectAccessService,
    ProjectsService,
    MonitorsService,
    ChannelsService,
    IncidentsService,
    LogsService,
    OverviewService,
    LiveHub,
    GithubWebhookService,
    DemoService,
    DemoScheduler,
    McpTokensService,
    McpToolsService,
    SimilarErrorsService,
    GatewayHealthChecks,
  ],
})
export class AppModule {}
