import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorReporter, errorMessage } from '@app/common';
import { EventPublisher } from './event-publisher.service';

const MAX_PER_MINUTE = 30;

/**
 * PulseBoard monitoring itself: when SELF_PROJECT_ID is set, unexpected errors
 * and dead-lettered messages become log lines in that project, so they open
 * incidents like any other service's errors.
 */
@Injectable()
export class SelfReporter implements ErrorReporter {
  private readonly logger = new Logger(SelfReporter.name);
  private readonly projectId: string | undefined;
  private windowStart = 0;
  private sent = 0;

  constructor(
    config: ConfigService,
    private readonly publisher: EventPublisher,
  ) {
    this.projectId = config.get<string>('SELF_PROJECT_ID');
  }

  /** Records one of PulseBoard's own errors. Never throws and never blocks the caller. */
  report(message: string, stack?: string): void {
    if (!this.projectId || !this.allow()) return;
    void this.send(this.projectId, message, stack);
  }

  /** Reports a dead-lettered message, unless it came from this project: that would loop. */
  reportDeadLetter(queue: string, reason: string, raw: unknown): void {
    const payload = (raw as { payload?: { projectId?: unknown } } | null)
      ?.payload;
    if (payload?.projectId === this.projectId) return;
    this.report(`${queue}: message dead-lettered: ${reason}`);
  }

  private async send(
    projectId: string,
    message: string,
    stack?: string,
  ): Promise<void> {
    try {
      await this.publisher.publish('log.received', {
        projectId,
        logs: [
          {
            service: this.publisher.source,
            level: 'error',
            message: message.slice(0, 4000),
            metadata: stack ? { stack: stack.slice(0, 4000) } : {},
            traceId: null,
            timestamp: new Date(),
          },
        ],
      });
    } catch (error) {
      this.logger.warn(`Self-report failed: ${errorMessage(error)}`);
    }
  }

  /** Caps reports, so an error storm cannot flood the broker's free quota. */
  private allow(): boolean {
    const now = Date.now();
    if (now - this.windowStart > 60_000) {
      this.windowStart = now;
      this.sent = 0;
    }
    this.sent += 1;
    return this.sent <= MAX_PER_MINUTE;
  }
}
