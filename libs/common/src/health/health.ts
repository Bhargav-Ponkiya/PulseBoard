import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  DynamicModule,
} from '@nestjs/common';
import { Public } from '../decorators/public.decorator';
import { errorMessage } from '../errors/error-message';

/** Throws (or rejects) when the dependency is not usable. */
export type DependencyCheck = () => void | Promise<void>;

export interface DependencyStatus {
  name: string;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export interface ReadinessReport {
  service: string;
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  checks: DependencyStatus[];
}

export const HEALTH_OPTIONS = 'HEALTH_OPTIONS';

export interface HealthOptions {
  service: string;
}

/** Registry each service fills with its dependency checks (Postgres, Mongo, Redis, RabbitMQ). */
@Injectable()
export class HealthRegistry {
  private readonly logger = new Logger(HealthRegistry.name);
  private readonly checks = new Map<string, DependencyCheck>();
  private service = 'unknown';
  private readonly startedAt = Date.now();

  /** Sets the service name reported by the health endpoints. */
  setService(name: string): void {
    this.service = name;
  }

  /** Adds or replaces a named dependency check. */
  register(name: string, check: DependencyCheck): void {
    this.checks.set(name, check);
  }

  /** Runs every check in parallel with a 3 s timeout each. */
  async readiness(): Promise<ReadinessReport> {
    const results = await Promise.all(
      [...this.checks.entries()].map(
        async ([name, check]): Promise<DependencyStatus> => {
          const started = Date.now();
          try {
            await Promise.race([
              check(),
              new Promise<never>((_, reject) =>
                setTimeout(
                  () => reject(new Error('timed out after 3000ms')),
                  3000,
                ),
              ),
            ]);
            return { name, ok: true, latencyMs: Date.now() - started };
          } catch (error) {
            // Health output is public: driver errors can contain hostnames.
            this.logger.warn(`Check ${name} failed: ${errorMessage(error)}`);
            return {
              name,
              ok: false,
              latencyMs: Date.now() - started,
              error: 'unavailable',
            };
          }
        },
      ),
    );
    return {
      service: this.service,
      status: results.every((r) => r.ok) ? 'ok' : 'degraded',
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
      checks: results,
    };
  }

  /** Liveness payload: the process is up and serving HTTP. */
  liveness(): { service: string; status: 'ok'; uptimeSeconds: number } {
    return {
      service: this.service,
      status: 'ok',
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
    };
  }
}

@Controller('health')
export class HealthController {
  constructor(private readonly registry: HealthRegistry) {}

  /** Liveness: cheap, no dependency calls (used by Render's health check). */
  @Public()
  @Get()
  live(): { service: string; status: 'ok'; uptimeSeconds: number } {
    return this.registry.liveness();
  }

  /** Readiness: 200 when every dependency answers, 503 otherwise. */
  @Public()
  @Get('ready')
  async ready(): Promise<ReadinessReport> {
    const report = await this.registry.readiness();
    if (report.status !== 'ok') {
      throw new HttpException(report, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return report;
  }
}

@Module({})
export class HealthModule {
  /** Registers `/health` and `/health/ready` for the named service. */
  static forService(service: string): DynamicModule {
    return {
      module: HealthModule,
      global: true,
      controllers: [HealthController],
      providers: [
        {
          provide: HealthRegistry,
          useFactory: () => {
            const registry = new HealthRegistry();
            registry.setService(service);
            return registry;
          },
        },
      ],
      exports: [HealthRegistry],
    };
  }
}
