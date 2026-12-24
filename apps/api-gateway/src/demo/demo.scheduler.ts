import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DemoService } from './demo.service';
import { errorMessage } from '@app/common';

/**
 * Resets the demo every day at 04:00 UTC while the service is awake. When the
 * free host is asleep at that time, the reset happens at the next boot instead
 * (DemoService checks the last reset time on startup).
 */
@Injectable()
export class DemoScheduler {
  private readonly logger = new Logger(DemoScheduler.name);

  constructor(
    private readonly demo: DemoService,
    private readonly config: ConfigService,
  ) {}

  /** Daily demo reset. */
  @Cron('0 4 * * *', { timeZone: 'UTC' })
  async dailyReset(): Promise<void> {
    if (this.config.get<boolean>('DEMO_ENABLED') !== true) return;
    try {
      await this.demo.reset('daily-schedule');
    } catch (error) {
      this.logger.error(`Daily demo reset failed: ${errorMessage(error)}`);
    }
  }
}
