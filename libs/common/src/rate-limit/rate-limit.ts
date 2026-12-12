import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module';

export interface RateLimitRule {
  /** Logical bucket name, e.g. `auth:login`. */
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

const RATE_LIMIT_KEY = 'pulseboard:rate-limit';

/** Applies a fixed-window, per-client-IP rate limit to a route. */
export const RateLimit = (rule: RateLimitRule) =>
  SetMetadata(RATE_LIMIT_KEY, rule);

/** Returns the client IP, honouring X-Forwarded-For when the app trusts its proxy. */
export function clientIp(req: Request): string {
  return (req.ip ?? req.socket.remoteAddress ?? 'unknown').replace(
    /^::ffff:/,
    '',
  );
}

@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Counts one hit for `key` in a fixed window and reports whether it is allowed. */
  async hit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const redisKey = `rate:${key}`;
    const results = await this.redis
      .multi()
      .incr(redisKey)
      .expire(redisKey, windowSeconds, 'NX')
      .ttl(redisKey)
      .exec();
    const count = Number(results?.[0]?.[1] ?? 0);
    const ttl = Number(results?.[2]?.[1] ?? windowSeconds);
    return {
      allowed: count <= limit,
      count,
      retryAfterSeconds: Math.max(ttl, 1),
    };
  }

  /** Like {@link hit} but throws a 429 when the limit is exceeded. */
  async consume(
    key: string,
    limit: number,
    windowSeconds: number,
    message?: string,
  ): Promise<void> {
    const result = await this.hit(key, limit, windowSeconds);
    if (!result.allowed) {
      throw new HttpException(
        {
          message:
            message ??
            `Too many requests. Try again in ${result.retryAfterSeconds}s.`,
          retryAfterSeconds: result.retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  /** Enforces the {@link RateLimit} rule declared on the handler, if any. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<RateLimitRule | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!rule) return true;
    const req = context.switchToHttp().getRequest<Request>();
    await this.limiter.consume(
      `${rule.name}:${clientIp(req)}`,
      rule.limit,
      rule.windowSeconds,
    );
    return true;
  }
}
