import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Request } from 'express';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { REDIS_CLIENT, sha256 } from '@app/common';
import { Project } from '@app/database';

export interface ApiKeyProject {
  id: string;
  isDemo: boolean;
}

export type RequestWithProject = Request & { project?: ApiKeyProject };

const CACHE_TTL_SECONDS = 300;
const KEY_PATTERN = /^pb_(live|test)_[A-Za-z0-9_-]{20,64}$/;

/**
 * Authenticates ingest calls with a project API key (`X-API-Key` header or
 * `Authorization: Bearer`). Only the SHA-256 of the key is stored and compared;
 * lookups are cached in Redis for 5 minutes (a revoked key stops working
 * within that window, or immediately when the gateway clears the cache).
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(ApiKeyGuard.name);

  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Resolves the API key to a project and attaches it to the request. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithProject>();
    const key = this.extractKey(request);
    if (!key || !KEY_PATTERN.test(key)) {
      throw new UnauthorizedException(
        'Missing or malformed API key. Send it as the X-API-Key header.',
      );
    }
    const hash = sha256(key);
    const cacheKey = `apikey:valid:${hash}`;

    const cached = await this.redis.get(cacheKey).catch(() => null);
    if (cached) {
      if (cached === 'invalid')
        throw new UnauthorizedException('Invalid API key');
      request.project = JSON.parse(cached) as ApiKeyProject;
      return true;
    }

    const project = await this.projects.findOne({
      where: { apiKeyHash: hash },
      select: { id: true, isDemo: true },
    });
    if (!project) {
      await this.redis
        .set(cacheKey, 'invalid', 'EX', 60)
        .catch(() => undefined);
      throw new UnauthorizedException('Invalid API key');
    }
    const value: ApiKeyProject = { id: project.id, isDemo: project.isDemo };
    await this.redis
      .set(cacheKey, JSON.stringify(value), 'EX', CACHE_TTL_SECONDS)
      .catch((error: Error) => {
        this.logger.warn(`Could not cache API key lookup: ${error.message}`);
      });
    request.project = value;
    return true;
  }

  private extractKey(request: Request): string | null {
    const header = request.headers['x-api-key'];
    if (typeof header === 'string' && header.length > 0) return header.trim();
    const auth = request.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
    return null;
  }
}
