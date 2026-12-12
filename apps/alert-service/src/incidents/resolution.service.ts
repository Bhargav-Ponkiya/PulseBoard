import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { AlertGate, LivePublisher, REDIS_CLIENT } from '@app/common';
import { EventEnvelope } from '@app/contracts';
import { Incident, IncidentStatus } from '@app/database';
import { SimilarityService } from '../correlation/similarity.service';
import { NotifierService } from '../notify/notifier.service';
import { ActiveIncidentRegistry } from './active-incident.registry';
import { TimelineService } from './timeline.service';

const QUIET_CHECK_INTERVAL_MS = 60_000;

/** Must match ErrorRateEvaluator's key in the ingestor. */
const lastErrorKey = (projectId: string, service: string): string =>
  `errors:last:${projectId}:${service}`;

/**
 * Resolves incidents: when a monitor recovers, when a user (or the demo reset)
 * resolves one, or when an error-rate incident's service has been quiet for
 * INCIDENT_QUIET_MINUTES. Resolution releases the alert gate and stores the
 * root cause on the error signatures for future similarity matches.
 */
@Injectable()
export class ResolutionService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ResolutionService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly gate: AlertGate,
    private readonly active: ActiveIncidentRegistry,
    private readonly timeline: TimelineService,
    private readonly similarity: SimilarityService,
    private readonly notifier: NotifierService,
    private readonly live: LivePublisher,
  ) {}

  /** Loads unresolved error-rate incidents and starts the quiet-period check. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const open = await this.incidents
        .createQueryBuilder('i')
        .select(['i.id', 'i.projectId', 'i.service'])
        .where("i.status <> 'resolved' AND i.source = 'error_rate'")
        .getMany();
      for (const incident of open) this.active.track(incident);
    } catch (error) {
      this.logger.warn(
        `Could not load open incidents: ${error instanceof Error ? error.message : error}`,
      );
    }
    this.timer = setInterval(
      () => void this.checkQuietPeriods(),
      QUIET_CHECK_INTERVAL_MS,
    );
    this.timer.unref();
  }

  /** Stops the quiet-period check. */
  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Handles incident.resolved. */
  async onResolved(event: EventEnvelope<'incident.resolved'>): Promise<void> {
    const p = event.payload;
    const query = this.incidents
      .createQueryBuilder('i')
      .where('i."projectId" = :projectId AND i.status <> :resolved', {
        projectId: p.projectId,
        resolved: IncidentStatus.RESOLVED,
      });
    if (p.incidentId) {
      query.andWhere('i.id = :id', { id: p.incidentId });
    } else {
      query.andWhere('i.service = :service', { service: p.service });
      if (p.reason === 'monitor_recovered') {
        query.andWhere(
          'i.source = \'monitor\' AND i."monitorId" = :monitorId',
          { monitorId: p.monitorId },
        );
      }
    }
    const incident = await query.getOne();
    if (!incident) {
      // Nothing to resolve, but a recovered monitor must still free its gate.
      if (p.reason === 'monitor_recovered')
        await this.gate.release(p.projectId, p.service);
      return;
    }
    await this.resolve(incident, p.reason, p.actor, p.resolvedAt);
  }

  /** Marks an incident resolved exactly once and runs the follow-up steps. */
  async resolve(
    incident: Incident,
    reason: string,
    actor: string,
    at: Date,
  ): Promise<void> {
    const result = await this.incidents
      .createQueryBuilder()
      .update()
      .set({
        status: IncidentStatus.RESOLVED,
        resolvedAt: at,
        resolvedReason: reason,
      })
      .where('id = :id AND status <> :resolved', {
        id: incident.id,
        resolved: IncidentStatus.RESOLVED,
      })
      .execute();
    if (!result.affected) return;

    this.active.untrack(incident.id);
    await this.gate.release(incident.projectId, incident.service);
    const durationMin = Math.max(
      1,
      Math.round((at.getTime() - incident.startedAt.getTime()) / 60000),
    );
    const reasonText: Record<string, string> = {
      monitor_recovered: 'monitor recovered',
      quiet_period: 'no new errors during the quiet period',
      user: `resolved by ${actor}`,
      demo_reset: 'demo reset',
    };
    await this.timeline.add(
      incident.id,
      'resolved',
      `Resolved after ${durationMin} min: ${reasonText[reason] ?? reason}`,
      { reason },
      actor,
    );
    const resolution = incident.rca
      ? `${incident.rca.probableCause} Fix: ${incident.rca.immediateFix}`
      : null;
    await this.similarity.recordResolution(
      incident.projectId,
      incident.id,
      resolution,
      at,
    );
    await this.live.publish(incident.projectId, {
      type: 'INCIDENT_RESOLVED',
      incidentId: incident.id,
      service: incident.service,
      reason,
    });
    if (incident.notifiedAt && reason !== 'demo_reset') {
      await this.notifier.notify(
        {
          ...incident,
          status: IncidentStatus.RESOLVED,
          resolvedReason: reason,
        },
        'resolved',
      );
    }
    this.logger.log(`Resolved incident ${incident.id} (${reason})`);
  }

  private async checkQuietPeriods(): Promise<void> {
    for (const tracked of this.active.list()) {
      try {
        const stillNoisy = await this.redis.exists(
          lastErrorKey(tracked.projectId, tracked.service),
        );
        if (stillNoisy) continue;
        const incident = await this.incidents.findOne({
          where: { id: tracked.id },
        });
        if (!incident || incident.status === IncidentStatus.RESOLVED) {
          this.active.untrack(tracked.id);
          continue;
        }
        await this.resolve(
          incident,
          'quiet_period',
          'alert-service',
          new Date(),
        );
      } catch (error) {
        this.logger.warn(
          `Quiet-period check failed for ${tracked.id}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }
}
