import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { Model } from 'mongoose';
import { Repository } from 'typeorm';
import { assertPublicHttpUrl, AuthUser, UnsafeUrlError } from '@app/common';
import { MonitorConfig } from '@app/contracts';
import { Metric, Monitor, MonitorStatus } from '@app/database';
import { EventPublisher } from '@app/rabbitmq';
import { ProjectAccessService } from '../projects/project-access.service';
import { CreateMonitorDto, UpdateMonitorDto } from './monitor.dto';

export const MAX_MONITORS_PER_PROJECT = 10;

export interface MonitorStats {
  windowHours: number;
  checks: number;
  uptimePercent: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  series: Array<{ t: string; latencyMs: number; status: 'UP' | 'DOWN' }>;
}

export interface MonitorView {
  id: string;
  projectId: string;
  name: string;
  service: string;
  url: string;
  intervalSeconds: number;
  expectedStatus: number;
  timeoutMs: number;
  isActive: boolean;
  currentStatus: MonitorStatus;
  createdAt: string;
  stats: MonitorStats;
}

/** Uptime monitors. Every change is broadcast to the poller over RabbitMQ. */
@Injectable()
export class MonitorsService {
  constructor(
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    @InjectModel(Metric.name) private readonly metrics: Model<Metric>,
    private readonly access: ProjectAccessService,
    private readonly publisher: EventPublisher,
    private readonly config: ConfigService,
  ) {}

  /** Lists a project's monitors with 24-hour statistics computed from stored checks. */
  async list(user: AuthUser, projectId: string): Promise<MonitorView[]> {
    await this.access.require(user, projectId);
    const rows = await this.monitors.find({
      where: { projectId },
      order: { createdAt: 'ASC' },
    });
    return Promise.all(rows.map((m) => this.toView(m)));
  }

  /** Creates a monitor after checking the URL is public (SSRF guard). */
  async create(
    user: AuthUser,
    projectId: string,
    dto: CreateMonitorDto,
  ): Promise<MonitorView> {
    await this.access.require(user, projectId);
    if (
      (await this.monitors.count({ where: { projectId } })) >=
      MAX_MONITORS_PER_PROJECT
    ) {
      throw new BadRequestException(
        `A project can have up to ${MAX_MONITORS_PER_PROJECT} monitors.`,
      );
    }
    await this.assertUrl(dto.url);
    const monitor = await this.monitors.save(
      this.monitors.create({
        projectId,
        name: dto.name,
        url: dto.url,
        service: dto.service ?? 'default',
        intervalSeconds: dto.intervalSeconds ?? 300,
        expectedStatus: dto.expectedStatus ?? 200,
        timeoutMs: dto.timeoutMs ?? 10000,
        isActive: true,
        currentStatus: MonitorStatus.PENDING,
      }),
    );
    await this.broadcast(monitor, 'check_now');
    return this.toView(monitor);
  }

  /** Updates a monitor and reschedules it. */
  async update(
    user: AuthUser,
    projectId: string,
    monitorId: string,
    dto: UpdateMonitorDto,
  ): Promise<MonitorView> {
    const monitor = await this.requireMonitor(user, projectId, monitorId);
    if (dto.url && dto.url !== monitor.url) await this.assertUrl(dto.url);
    Object.assign(monitor, dto);
    if (dto.isActive === false) monitor.currentStatus = MonitorStatus.PENDING;
    const saved = await this.monitors.save(monitor);
    await this.broadcast(saved, 'upsert');
    return this.toView(saved);
  }

  /** Deletes a monitor. */
  async remove(
    user: AuthUser,
    projectId: string,
    monitorId: string,
  ): Promise<void> {
    const monitor = await this.requireMonitor(user, projectId, monitorId);
    await this.monitors.delete({ id: monitor.id });
    await this.publisher.publish('monitor.config_changed', {
      action: 'delete',
      monitorId: monitor.id,
    });
  }

  /** Asks the poller to check right away. */
  async checkNow(
    user: AuthUser,
    projectId: string,
    monitorId: string,
  ): Promise<{ queued: true }> {
    const monitor = await this.requireMonitor(user, projectId, monitorId);
    if (!monitor.isActive)
      throw new BadRequestException('Resume the monitor before checking it.');
    await this.broadcast(monitor, 'check_now');
    return { queued: true };
  }

  /** Active monitors for the poller's startup sync (internal endpoint). */
  async listActiveForPoller(): Promise<
    Array<MonitorConfig & { currentStatus: MonitorStatus }>
  > {
    const rows = await this.monitors.find({ where: { isActive: true } });
    return rows.map((m) => ({
      ...this.toConfig(m),
      currentStatus: m.currentStatus,
    }));
  }

  private async requireMonitor(
    user: AuthUser,
    projectId: string,
    monitorId: string,
  ): Promise<Monitor> {
    await this.access.require(user, projectId);
    const monitor = await this.monitors.findOne({
      where: { id: monitorId, projectId },
    });
    if (!monitor) throw new NotFoundException('Monitor not found');
    return monitor;
  }

  private async assertUrl(url: string): Promise<void> {
    try {
      await assertPublicHttpUrl(
        url,
        this.config.get<boolean>('ALLOW_PRIVATE_MONITOR_TARGETS') === true,
      );
    } catch (error) {
      if (error instanceof UnsafeUrlError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }

  private toConfig(m: Monitor): MonitorConfig {
    return {
      id: m.id,
      projectId: m.projectId,
      name: m.name,
      service: m.service,
      url: m.url,
      intervalSeconds: m.intervalSeconds,
      expectedStatus: m.expectedStatus,
      timeoutMs: m.timeoutMs,
      isActive: m.isActive,
    };
  }

  private async broadcast(
    monitor: Monitor,
    action: 'upsert' | 'check_now',
  ): Promise<void> {
    await this.publisher.publish('monitor.config_changed', {
      action,
      monitor: this.toConfig(monitor),
    });
  }

  private async toView(m: Monitor): Promise<MonitorView> {
    return {
      id: m.id,
      projectId: m.projectId,
      name: m.name,
      service: m.service,
      url: m.url,
      intervalSeconds: m.intervalSeconds,
      expectedStatus: m.expectedStatus,
      timeoutMs: m.timeoutMs,
      isActive: m.isActive,
      currentStatus: m.currentStatus,
      createdAt: m.createdAt.toISOString(),
      stats: await this.stats(m.id, 24),
    };
  }

  /** Uptime and latency percentiles over the last `hours`, from stored checks. */
  async stats(monitorId: string, hours: number): Promise<MonitorStats> {
    const since = new Date(Date.now() - hours * 3600_000);
    const rows = await this.metrics
      .find(
        { monitorId, timestamp: { $gte: since } },
        { status: 1, latencyMs: 1, timestamp: 1 },
      )
      .sort({ timestamp: 1 })
      .lean();
    if (rows.length === 0) {
      return {
        windowHours: hours,
        checks: 0,
        uptimePercent: null,
        p50LatencyMs: null,
        p95LatencyMs: null,
        lastCheckedAt: null,
        lastLatencyMs: null,
        series: [],
      };
    }
    const up = rows.filter((r) => r.status === 'UP');
    const latencies = up.map((r) => r.latencyMs).sort((a, b) => a - b);
    const pct = (p: number): number | null =>
      latencies.length === 0
        ? null
        : latencies[
            Math.min(
              latencies.length - 1,
              Math.floor((p / 100) * latencies.length),
            )
          ];
    const step = Math.max(1, Math.ceil(rows.length / 60));
    const last = rows[rows.length - 1];
    return {
      windowHours: hours,
      checks: rows.length,
      uptimePercent: Math.round((up.length / rows.length) * 10000) / 100,
      p50LatencyMs: pct(50),
      p95LatencyMs: pct(95),
      lastCheckedAt: last.timestamp.toISOString(),
      lastLatencyMs: last.latencyMs,
      series: rows
        .filter((_r, i) => i % step === 0 || i === rows.length - 1)
        .map((r) => ({
          t: r.timestamp.toISOString(),
          latencyMs: r.latencyMs,
          status: r.status as 'UP' | 'DOWN',
        })),
    };
  }
}
