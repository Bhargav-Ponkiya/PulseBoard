import { Global, Module } from '@nestjs/common';
import { RegionGate } from '@app/common';
import { AiRegionService } from './ai-region.service';
import { AiService } from './ai.service';

/** Provides {@link AiService} and the region rules. Requires ConfigModule, RedisModule and DatabaseModule. */
@Global()
@Module({
  providers: [AiService, AiRegionService, RegionGate],
  exports: [AiService, AiRegionService, RegionGate],
})
export class AiModule {}
