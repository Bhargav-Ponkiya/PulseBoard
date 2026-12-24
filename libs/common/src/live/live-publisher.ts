import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { liveChannel, LiveEvent } from '@app/contracts';
import { errorMessage } from '../errors/error-message';
import { REDIS_CLIENT } from '../redis/redis.module';

/**
 * Pushes dashboard events to `live:stream:{projectId}` (Redis pub/sub); the API
 * gateway relays them to browsers over SSE. Best effort: a failed publish is
 * logged, never thrown, because live updates must not break the pipeline.
 */
@Injectable()
export class LivePublisher {
  private readonly logger = new Logger(LivePublisher.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Publishes one live event for a project. */
  async publish(projectId: string, event: LiveEvent): Promise<void> {
    try {
      await this.redis.publish(liveChannel(projectId), JSON.stringify(event));
    } catch (error) {
      this.logger.warn(`Live publish failed: ${errorMessage(error)}`);
    }
  }
}
