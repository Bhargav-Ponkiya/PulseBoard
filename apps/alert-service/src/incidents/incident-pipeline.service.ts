import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { AiRegionService } from '@app/ai';
import { LivePublisher } from '@app/common';
import { EventEnvelope } from '@app/contracts';
import {
  EvidenceItem,
  Incident,
  IncidentSeverity,
  IncidentStatus,
  Monitor,
  Project,
  RcaStatus,
  likelyCause,
} from '@app/database';
import { EventPublisher } from '@app/rabbitmq';
import { CommitCorrelationService } from '../correlation/commit-correlation.service';
import { SimilarityService } from '../correlation/similarity.service';
import { NotifierService } from '../notify/notifier.service';
import { ActiveIncidentRegistry } from './active-incident.registry';
import { EvidenceService } from './evidence.service';
import { TimelineService } from './timeline.service';

/** How long a suppressed count waits for its incident before it is dropped. */
const SUPPRESSED_WAIT_MS = 30_000;

interface PgDriverError {
  code?: string;
  constraint?: string;
}

/**
 * Opens an incident and assembles everything an on-call engineer needs, in
 * order, publishing a live event after each stage so the dashboard can show
 * the investigation unfolding:
 *   opened → evidence (error groups) → suspect commits → similar past
 *   incidents → notification → RCA requested (handled by RcaService).
 * Exactly-once effect: the trigger event id is unique in Postgres, and a
 * partial unique index allows one unresolved incident per project + service.
 */
/** SQL that only ever raises the error count: two handlers update it concurrently. */
const atLeast = (count: number): string =>
  `GREATEST("errorCount", ${Math.trunc(count)})`;

@Injectable()
export class IncidentPipeline {
  private readonly logger = new Logger(IncidentPipeline.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    private readonly evidence: EvidenceService,
    private readonly commits: CommitCorrelationService,
    private readonly similarity: SimilarityService,
    private readonly timeline: TimelineService,
    private readonly notifier: NotifierService,
    private readonly live: LivePublisher,
    private readonly publisher: EventPublisher,
    private readonly active: ActiveIncidentRegistry,
    private readonly regions: AiRegionService,
  ) {}

  /** Handles incident.triggered: creates (or resumes) the incident and runs every stage. */
  async open(event: EventEnvelope<'incident.triggered'>): Promise<void> {
    const trigger = event.payload;
    const project = await this.projects.findOne({
      where: { id: trigger.projectId },
    });
    if (!project) {
      this.logger.warn(
        `Ignoring trigger for unknown project ${trigger.projectId}`,
      );
      return;
    }

    let incident = await this.incidents.findOne({
      where: { triggerEventId: event.id },
    });
    if (!incident) {
      const created = await this.create(event, project);
      if (!created) return; // folded into the already-active incident
      incident = created;
    }
    if (incident.status === IncidentStatus.RESOLVED) return;

    // Stage 1: evidence
    const evidence = await this.collectEvidence(
      incident,
      trigger.signal.sampleMessage,
    );
    incident.evidence = evidence;
    incident.errorCount = Math.max(
      incident.errorCount,
      evidence.reduce((sum, e) => sum + e.count, 0),
    );
    await this.incidents.update(
      { id: incident.id },
      { evidence, errorCount: () => atLeast(incident.errorCount) },
    );
    await this.timeline.add(
      incident.id,
      'evidence_collected',
      `Collected ${evidence.length} error group(s)`,
      {
        groups: evidence.length,
      },
    );
    await this.live.publish(incident.projectId, {
      type: 'INCIDENT_UPDATED',
      incidentId: incident.id,
      stage: 'evidence',
    });

    // Stage 2: suspect commits
    const suspects = await this.commits.correlate(
      project,
      incident.startedAt,
      evidence,
    );
    const likely = likelyCause(suspects);
    incident.suspectCommits = suspects;
    await this.incidents.update(
      { id: incident.id },
      { suspectCommits: suspects },
    );
    await this.timeline.add(
      incident.id,
      'commits_correlated',
      likely
        ? `Likely cause: ${likely.sha.slice(0, 7)} by ${likely.author} (score ${likely.score})`
        : 'No likely culprit among recent commits',
      { candidates: suspects.length },
    );
    await this.live.publish(incident.projectId, {
      type: 'INCIDENT_UPDATED',
      incidentId: incident.id,
      stage: 'commits',
    });

    // Stage 3: similar past incidents (vector search)
    const topFingerprint =
      evidence[0]?.fingerprint ?? trigger.signal.topFingerprint;
    const fingerprints = evidence
      .map((e) => e.fingerprint)
      .filter((f) => !f.startsWith('monitor:'));
    const similar =
      topFingerprint && !topFingerprint.startsWith('monitor:')
        ? await this.similarity.findSimilar(
            incident.projectId,
            topFingerprint,
            incident.id,
            await this.regions.forIncident(incident),
          )
        : [];
    incident.similarIncidents = similar;
    await this.incidents.update(
      { id: incident.id },
      { similarIncidents: similar, topFingerprint: topFingerprint ?? null },
    );
    await this.similarity.linkIncident(
      incident.projectId,
      fingerprints,
      incident,
    );
    await this.timeline.add(
      incident.id,
      'similar_found',
      similar.length > 0
        ? `${similar.length} similar past incident(s), best match ${Math.round(similar[0].similarity * 100)}%`
        : 'No similar past incidents',
      { matches: similar.length, method: similar[0]?.method ?? null },
    );
    await this.live.publish(incident.projectId, {
      type: 'INCIDENT_UPDATED',
      incidentId: incident.id,
      stage: 'similar',
    });

    // Stage 4: notify once
    const claimed = await this.incidents
      .createQueryBuilder()
      .update()
      .set({ notifiedAt: () => 'now()' })
      .where('id = :id AND "notifiedAt" IS NULL', { id: incident.id })
      .execute();
    if (claimed.affected) {
      const delivered = await this.notifier.notify(incident, 'opened');
      if (delivered > 0)
        await this.timeline.add(
          incident.id,
          'notified',
          `Notified ${delivered} channel(s)`,
        );
    }

    // Stage 5: root-cause analysis runs on its own queue (retries never re-open the incident)
    if (incident.rcaStatus === RcaStatus.PENDING) {
      await this.publisher.publish('incident.rca_requested', {
        projectId: incident.projectId,
        incidentId: incident.id,
        requestedBy: 'system',
      });
    }
  }

  /** Handles incident.alert_suppressed: stores the absolute suppressed count (idempotent). */
  async recordSuppressed(
    event: EventEnvelope<'incident.alert_suppressed'>,
  ): Promise<void> {
    const { projectId, service, suppressedCount } = event.payload;
    const incident = await this.incidents
      .createQueryBuilder('i')
      .where(
        'i."projectId" = :projectId AND i.service = :service AND i.status <> :resolved',
        {
          projectId,
          service,
          resolved: IncidentStatus.RESOLVED,
        },
      )
      .getOne();
    if (!incident) {
      await this.requireTriggerHandled(event);
      return;
    }
    if (suppressedCount <= incident.suppressedCount) return;
    // For error rates, every error past the threshold is one suppressed alert,
    // so the two together are the errors seen so far.
    const project =
      incident.source === 'error_rate'
        ? await this.projects.findOneBy({ id: projectId })
        : null;
    const errors = project ? project.alertErrorThreshold + suppressedCount : 0;
    await this.incidents.update(
      { id: incident.id },
      { suppressedCount, errorCount: () => atLeast(errors) },
    );
    await this.live.publish(projectId, {
      type: 'ALERT_SUPPRESSED',
      incidentId: incident.id,
      service,
      suppressedCount,
    });
  }

  /**
   * Messages are handled concurrently, so a suppressed count can overtake the
   * trigger that opens its incident. Throwing schedules a retry with backoff;
   * old events are dropped because their incident will never exist.
   */
  private async requireTriggerHandled(
    event: EventEnvelope<'incident.alert_suppressed'>,
  ): Promise<void> {
    const ageMs = Date.now() - new Date(event.occurredAt).getTime();
    if (ageMs > SUPPRESSED_WAIT_MS) return;
    const handled = await this.incidents.exists({
      where: { triggerEventId: event.payload.triggerEventId },
    });
    if (!handled) throw new Error('Incident for this alert is not open yet');
  }

  private async create(
    event: EventEnvelope<'incident.triggered'>,
    project: Project,
  ): Promise<Incident | null> {
    const trigger = event.payload;
    const monitor = trigger.monitorId
      ? await this.monitors.findOne({ where: { id: trigger.monitorId } })
      : null;
    const title =
      trigger.source === 'monitor'
        ? `${monitor?.name ?? trigger.service} is down${trigger.signal.errorCode ? ` (${trigger.signal.errorCode})` : ''}`
        : `${trigger.service}: ${firstLine(trigger.signal.sampleMessage ?? 'error rate above threshold')}`;
    try {
      const incident = await this.incidents.save(
        this.incidents.create({
          projectId: project.id,
          monitorId: trigger.monitorId,
          service: trigger.service,
          title: title.slice(0, 200),
          status: IncidentStatus.OPEN,
          severity:
            trigger.source === 'monitor'
              ? IncidentSeverity.CRITICAL
              : IncidentSeverity.MAJOR,
          source: trigger.source,
          triggerEventId: event.id,
          correlationId: event.correlationId,
          startedAt: trigger.startedAt,
          errorCount: trigger.signal.errorCount,
          topFingerprint: trigger.signal.topFingerprint,
          rcaStatus: RcaStatus.PENDING,
          evidence: [],
          suspectCommits: [],
          similarIncidents: [],
        }),
      );
      const detail =
        trigger.source === 'monitor'
          ? `Opened by uptime monitor: ${trigger.signal.sampleMessage ?? 'check failed'}`
          : `Opened: ${trigger.signal.errorCount} errors in ${trigger.signal.windowSeconds}s (threshold ${trigger.signal.threshold})`;
      await this.timeline.add(
        incident.id,
        'opened',
        detail,
        { signal: trigger.signal },
        event.source,
      );
      if (incident.source === 'error_rate') this.active.track(incident);
      await this.live.publish(project.id, {
        type: 'INCIDENT_OPENED',
        incidentId: incident.id,
        service: incident.service,
        title: incident.title,
        startedAt: incident.startedAt.toISOString(),
      });
      this.logger.warn(`Opened incident ${incident.id}: ${incident.title}`);
      return incident;
    } catch (error) {
      const driver =
        error instanceof QueryFailedError
          ? (error.driverError as PgDriverError)
          : null;
      if (
        driver?.code === '23505' &&
        driver.constraint === 'uq_incidents_trigger_event'
      ) {
        return this.incidents.findOne({ where: { triggerEventId: event.id } });
      }
      if (
        driver?.code === '23505' &&
        driver.constraint === 'uq_incidents_one_active'
      ) {
        // Another incident for this service is already active: this alert is a duplicate.
        await this.incidents
          .createQueryBuilder()
          .update()
          .set({ suppressedCount: () => '"suppressedCount" + 1' })
          .where(
            '"projectId" = :projectId AND service = :service AND status <> :resolved',
            {
              projectId: project.id,
              service: trigger.service,
              resolved: IncidentStatus.RESOLVED,
            },
          )
          .execute();
        return null;
      }
      throw error;
    }
  }

  private async collectEvidence(
    incident: Incident,
    monitorMessage: string | null,
  ): Promise<EvidenceItem[]> {
    const groups = await this.evidence.collect(
      incident.projectId,
      incident.service,
      incident.startedAt,
    );
    if (incident.source !== 'monitor') return groups;
    const monitorItem: EvidenceItem = {
      ref: 'E1',
      fingerprint: `monitor:${incident.monitorId ?? 'unknown'}`,
      service: incident.service,
      level: 'error',
      message: monitorMessage ?? 'Uptime check failed',
      count: incident.errorCount,
      firstSeen: incident.startedAt.toISOString(),
      lastSeen: incident.startedAt.toISOString(),
      sampleLogId: '',
      stack: null,
      filePaths: [],
    };
    return [monitorItem, ...groups.slice(0, 4)].map((item, index) => ({
      ...item,
      ref: `E${index + 1}`,
    }));
  }
}

function firstLine(text: string): string {
  const line = text.split('\n')[0].trim();
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
}
