import { Global, Module } from '@nestjs/common';
import { AiService } from './ai.service';

/** Provides {@link AiService}. Requires ConfigModule and RedisModule. */
@Global()
@Module({
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
