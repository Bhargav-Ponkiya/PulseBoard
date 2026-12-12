import {
  Controller,
  Get,
  Inject,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import Redis from 'ioredis';
import { Connection } from 'mongoose';
import { DataSource } from 'typeorm';
import { AiService } from '@app/ai';
import {
  HealthRegistry,
  Public,
  REDIS_CLIENT,
  ReadinessReport,
} from '@app/common';
import { isVectorIndexAvailable } from '@app/database';
import { EventPublisher } from '@app/rabbitmq';

export interface ServiceProbe {
  name: string;
  status: 'ok' | 'degraded' | 'down';
  latencyMs: number | null;
  detail: string | null;
}

export interface PlatformStatus {
  generatedAt: string;
  services: ServiceProbe[];
  dependencies: ReadinessReport['checks'];
  ai: {
    available: boolean;
    embeddingModel: string;
    vectorSearch: 'atlas' | 'fallback' | 'unknown';
  };
}

/** Registers the gateway's own dependency checks. */
@Injectable()
export class GatewayHealthChecks implements OnModuleInit {
  constructor(
    private readonly registry: HealthRegistry,
    private readonly publisher: EventPublisher,
    private readonly dataSource: DataSource,
    @InjectConnection() private readonly mongo: Connection,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Adds Postgres, MongoDB, Redis and RabbitMQ checks. */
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

/**
 * Public platform status used by the "waking the services" screen: one probe
 * per microservice plus the shared dependencies. Contains no secrets.
 */
@Controller('status')
export class StatusController {
  constructor(
    private readonly registry: HealthRegistry,
    private readonly config: ConfigService,
    private readonly ai: AiService,
  ) {}

  /** Probes every service's /health/ready endpoint in parallel. */
  @Public()
  @Get()
  async status(): Promise<PlatformStatus> {
    const self = await this.registry.readiness();
    const targets = (this.config.get<string>('SERVICE_HEALTH_URLS') ?? '')
      .split(',')
      .map((pair) => pair.trim())
      .filter(Boolean)
      .map((pair) => {
        const [name, url] = pair.split('=');
        return { name: name.trim(), url: (url ?? '').trim() };
      })
      .filter((t) => t.name && t.url);

    const probes = await Promise.all(
      targets.map(async ({ name, url }): Promise<ServiceProbe> => {
        const started = Date.now();
        try {
          const response = await fetch(
            `${url.replace(/\/$/, '')}/health/ready`,
            { signal: AbortSignal.timeout(4000) },
          );
          const latencyMs = Date.now() - started;
          if (response.ok)
            return { name, status: 'ok', latencyMs, detail: null };
          const body = (await response.json().catch(() => null)) as {
            error?: { details?: ReadinessReport };
          } | null;
          const failing =
            body?.error?.details?.checks
              ?.filter((c) => !c.ok)
              .map((c) => c.name) ?? [];
          return {
            name,
            status: 'degraded',
            latencyMs,
            detail: failing.length
              ? `waiting for ${failing.join(', ')}`
              : `HTTP ${response.status}`,
          };
        } catch {
          return {
            name,
            status: 'down',
            latencyMs: null,
            detail: 'not responding yet',
          };
        }
      }),
    );
    const vector = isVectorIndexAvailable();
    return {
      generatedAt: new Date().toISOString(),
      services: [
        {
          name: 'api-gateway',
          status: self.status === 'ok' ? 'ok' : 'degraded',
          latencyMs: 0,
          detail: null,
        },
        ...probes,
      ],
      dependencies: self.checks,
      ai: {
        available: this.ai.rcaAvailable,
        embeddingModel: this.ai.embeddingModel,
        vectorSearch:
          vector === null ? 'unknown' : vector ? 'atlas' : 'fallback',
      },
    };
  }
}
