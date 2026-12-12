import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { MonitorConfig, monitorConfigSchema } from '@app/contracts';
import { PollerService } from './poller.service';

interface ActiveMonitorsResponse {
  success: boolean;
  data: Array<MonitorConfig & { currentStatus: 'UP' | 'DOWN' | 'PENDING' }>;
}

/** Full re-sync with the gateway, so a missed config message heals itself. */
const RESYNC_INTERVAL_MS = 30 * 60 * 1000;

@Injectable()
export class SchedulerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SchedulerService.name);
  private readonly monitors = new Map<string, MonitorConfig>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly inFlight = new Set<string>();
  private resyncTimer: NodeJS.Timeout | null = null;
  private synced = false;
  private stopping = false;

  constructor(
    private readonly config: ConfigService,
    private readonly poller: PollerService,
  ) {}

  /** Loads active monitors in the background (boot is not blocked by a sleeping gateway). */
  onApplicationBootstrap(): void {
    void this.syncWithRetry();
    this.resyncTimer = setInterval(() => void this.sync(), RESYNC_INTERVAL_MS);
  }

  /** Stops all timers so the process can exit cleanly. */
  onApplicationShutdown(): void {
    this.stopping = true;
    if (this.resyncTimer) clearInterval(this.resyncTimer);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  /** True once the monitor list has been loaded from the gateway at least once. */
  isSynced(): boolean {
    return this.synced;
  }

  /** Number of monitors currently scheduled. */
  count(): number {
    return this.monitors.size;
  }

  /** Adds or updates a monitor; restarts its schedule when the interval or target changed. */
  upsert(monitor: MonitorConfig): void {
    if (!monitor.isActive) {
      this.remove(monitor.id);
      return;
    }
    const existing = this.monitors.get(monitor.id);
    this.monitors.set(monitor.id, monitor);
    if (
      existing &&
      existing.intervalSeconds === monitor.intervalSeconds &&
      this.timers.has(monitor.id)
    )
      return;
    this.clearTimer(monitor.id);
    this.schedule(
      monitor.id,
      existing ? 0 : this.initialDelay(monitor.intervalSeconds),
    );
    this.logger.log(
      `Scheduled ${monitor.name} every ${monitor.intervalSeconds}s`,
    );
  }

  /** Stops checking a monitor. */
  remove(monitorId: string): void {
    this.clearTimer(monitorId);
    this.monitors.delete(monitorId);
    this.poller.forget(monitorId);
  }

  /** Runs a check right away (the "Check now" button), outside the normal schedule. */
  async checkNow(monitor: MonitorConfig): Promise<void> {
    this.upsert(monitor);
    await this.runCheck(monitor.id);
  }

  private schedule(monitorId: string, delayMs: number): void {
    if (this.stopping) return;
    const timer = setTimeout(() => void this.tick(monitorId), delayMs);
    timer.unref();
    this.timers.set(monitorId, timer);
  }

  private async tick(monitorId: string): Promise<void> {
    const monitor = this.monitors.get(monitorId);
    if (!monitor) return;
    await this.runCheck(monitorId);
    if (this.monitors.has(monitorId))
      this.schedule(monitorId, monitor.intervalSeconds * 1000);
  }

  private async runCheck(monitorId: string): Promise<void> {
    const monitor = this.monitors.get(monitorId);
    if (!monitor || this.inFlight.has(monitorId)) return;
    this.inFlight.add(monitorId);
    try {
      await this.poller.check(monitor);
    } catch (error) {
      this.logger.error(
        `Check for ${monitor.name} failed to publish: ${error instanceof Error ? error.message : error}`,
      );
    } finally {
      this.inFlight.delete(monitorId);
    }
  }

  private clearTimer(monitorId: string): void {
    const timer = this.timers.get(monitorId);
    if (timer) clearTimeout(timer);
    this.timers.delete(monitorId);
  }

  /** Spreads first checks over the interval so monitors do not all fire together. */
  private initialDelay(intervalSeconds: number): number {
    return Math.floor(Math.random() * Math.min(intervalSeconds, 30) * 1000);
  }

  private async syncWithRetry(): Promise<void> {
    let delay = 2000;
    while (!this.stopping && !this.synced) {
      if (await this.sync()) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 60000);
    }
  }

  /** Replaces the schedule with the gateway's list of active monitors. */
  private async sync(): Promise<boolean> {
    const baseUrl = this.config.getOrThrow<string>('API_GATEWAY_URL');
    try {
      const response = await axios.get<ActiveMonitorsResponse>(
        `${baseUrl}/internal/monitors/active`,
        {
          headers: {
            'X-Internal-Secret':
              this.config.getOrThrow<string>('INTERNAL_SECRET'),
          },
          timeout: 15000,
        },
      );
      const incoming = new Map<string, MonitorConfig>();
      for (const raw of response.data.data) {
        const parsed = monitorConfigSchema.safeParse(raw);
        if (!parsed.success) {
          this.logger.warn(
            `Skipping invalid monitor ${raw.id}: ${parsed.error.message}`,
          );
          continue;
        }
        incoming.set(parsed.data.id, parsed.data);
        this.poller.seedState(parsed.data.id, raw.currentStatus);
      }
      for (const id of [...this.monitors.keys()])
        if (!incoming.has(id)) this.remove(id);
      for (const monitor of incoming.values()) this.upsert(monitor);
      this.synced = true;
      this.logger.log(`Synced ${incoming.size} active monitor(s)`);
      return true;
    } catch (error) {
      this.logger.warn(
        `Monitor sync failed: ${error instanceof Error ? error.message : error}`,
      );
      return false;
    }
  }
}
