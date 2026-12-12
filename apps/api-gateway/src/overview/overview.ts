import {
  Controller,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { Model } from 'mongoose';
import { MoreThan, Not, Repository } from 'typeorm';
import { AuthUser, CurrentUser } from '@app/common';
import {
  Incident,
  IncidentStatus,
  Log,
  Monitor,
  MonitorStatus,
} from '@app/database';
import { IncidentSummary, toSummary } from '../incidents/incidents';
import { ProjectAccessService } from '../projects/project-access.service';

export type ServiceHealth =
  | 'incident'
  | 'down'
  | 'degraded'
  | 'healthy'
  | 'no_data';

export interface ServiceStatusView {
  name: string;
  health: ServiceHealth;
  logs15m: number;
  errors15m: number;
  monitors: Array<{ id: string; name: string; status: MonitorStatus }>;
  activeIncidentId: string | null;
}

export interface OverviewView {
  generatedAt: string;
  overall: ServiceHealth;
  services: ServiceStatusView[];
  activeIncidents: IncidentSummary[];
  last7d: {
    incidents: number;
    resolved: number;
    meanTimeToResolveMinutes: number | null;
  };
  last24h: { logs: number; errors: number };
}

const RANK: Record<ServiceHealth, number> = {
  incident: 4,
  down: 3,
  degraded: 2,
  healthy: 1,
  no_data: 0,
};

/** The dashboard's first screen: health per service, active incidents, recent volume. */
@Injectable()
export class OverviewService {
  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    @InjectModel(Log.name) private readonly logs: Model<Log>,
    private readonly access: ProjectAccessService,
  ) {}

  /** Computes the overview from stored data (every number is a count or a measured duration). */
  async get(user: AuthUser, projectId: string): Promise<OverviewView> {
    await this.access.require(user, projectId);
    const now = Date.now();
    const since15m = new Date(now - 15 * 60_000);
    const since24h = new Date(now - 24 * 3600_000);
    const since7d = new Date(now - 7 * 24 * 3600_000);

    const [active, monitors, recent, perService, totals] = await Promise.all([
      this.incidents.find({
        where: { projectId, status: Not(IncidentStatus.RESOLVED) },
        order: { startedAt: 'DESC' },
      }),
      this.monitors.find({ where: { projectId } }),
      this.incidents.find({
        where: { projectId, startedAt: MoreThan(since7d) },
        select: { id: true, status: true, startedAt: true, resolvedAt: true },
      }),
      this.logs.aggregate<{
        _id: string;
        logs: number;
        errors: number;
        seen24h: number;
      }>([
        { $match: { projectId, timestamp: { $gte: since24h } } },
        {
          $group: {
            _id: '$service',
            seen24h: { $sum: 1 },
            logs: {
              $sum: { $cond: [{ $gte: ['$timestamp', since15m] }, 1, 0] },
            },
            errors: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ['$timestamp', since15m] },
                      { $in: ['$level', ['error', 'fatal']] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      this.logs.aggregate<{ _id: null; logs: number; errors: number }>([
        { $match: { projectId, timestamp: { $gte: since24h } } },
        {
          $group: {
            _id: null,
            logs: { $sum: 1 },
            errors: {
              $sum: { $cond: [{ $in: ['$level', ['error', 'fatal']] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const names = new Set<string>([
      ...monitors.map((m) => m.service),
      ...perService.map((s) => s._id),
    ]);
    const services: ServiceStatusView[] = [...names].sort().map((name) => {
      const stats = perService.find((s) => s._id === name);
      const serviceMonitors = monitors.filter(
        (m) => m.service === name && m.isActive,
      );
      const incident = active.find((i) => i.service === name);
      let health: ServiceHealth = 'no_data';
      if (incident) health = 'incident';
      else if (
        serviceMonitors.some((m) => m.currentStatus === MonitorStatus.DOWN)
      )
        health = 'down';
      else if ((stats?.errors ?? 0) > 0) health = 'degraded';
      else if (
        (stats?.seen24h ?? 0) > 0 ||
        serviceMonitors.some((m) => m.currentStatus === MonitorStatus.UP)
      )
        health = 'healthy';
      return {
        name,
        health,
        logs15m: stats?.logs ?? 0,
        errors15m: stats?.errors ?? 0,
        monitors: serviceMonitors.map((m) => ({
          id: m.id,
          name: m.name,
          status: m.currentStatus,
        })),
        activeIncidentId: incident?.id ?? null,
      };
    });

    const resolved = recent.filter((i) => i.resolvedAt);
    const mttr =
      resolved.length === 0
        ? null
        : Math.round(
            resolved.reduce(
              (sum, i) =>
                sum + ((i.resolvedAt?.getTime() ?? 0) - i.startedAt.getTime()),
              0,
            ) /
              resolved.length /
              60000,
          );
    const overall = services.reduce<ServiceHealth>(
      (worst, s) => (RANK[s.health] > RANK[worst] ? s.health : worst),
      'no_data',
    );

    return {
      generatedAt: new Date(now).toISOString(),
      overall,
      services,
      activeIncidents: active.map(toSummary),
      last7d: {
        incidents: recent.length,
        resolved: resolved.length,
        meanTimeToResolveMinutes: mttr,
      },
      last24h: { logs: totals[0]?.logs ?? 0, errors: totals[0]?.errors ?? 0 },
    };
  }
}

@Controller('projects/:projectId/overview')
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  /** Dashboard overview. */
  @Get()
  get(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<OverviewView> {
    return this.overview.get(user, projectId);
  }
}
