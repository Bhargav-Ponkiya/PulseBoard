import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InternalGuard, Public } from '@app/common';
import { MonitorConfig } from '@app/contracts';
import { MonitorStatus } from '@app/database';
import { DemoService } from '../demo/demo.service';
import { MonitorsService } from '../monitors/monitors.service';

/** Service-to-service endpoints, protected by the X-Internal-Secret header. */
@Public()
@UseGuards(InternalGuard)
@Controller('internal')
export class InternalController {
  constructor(
    private readonly monitors: MonitorsService,
    private readonly demo: DemoService,
  ) {}

  /** Active monitors, for the poller's startup sync. */
  @Get('monitors/active')
  active(): Promise<Array<MonitorConfig & { currentStatus: MonitorStatus }>> {
    return this.monitors.listActiveForPoller();
  }

  /** Resets the demo workspace (used by the scheduled keep-alive workflow and operators). */
  @Post('demo/reset')
  @HttpCode(HttpStatus.OK)
  resetDemo(): Promise<{ reset: true; at: string }> {
    return this.demo.reset('internal');
  }
}
