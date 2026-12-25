import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiRegionService, AiService, RcaInput } from '@app/ai';
import { LivePublisher, RegionGate } from '@app/common';
import { EventEnvelope } from '@app/contracts';
import {
  Incident,
  IncidentSeverity,
  IncidentStatus,
  Project,
  RcaStatus,
  likelyCause,
} from '@app/database';
import { TimelineService } from '../incidents/timeline.service';
import { NotifierService } from '../notify/notifier.service';
import { savedDemoReport } from './saved-demo-report';

/** The demo is shared, so its notes cannot say "your region": the reader may be someone else. */
const DEMO_AI_OFF =
  'No AI ran for this incident: the visitor who started it is in a place where Google’s free AI plan can’t be used, or that we couldn’t identify.';

/** The parts of an incident that the model is told about. */
export type RcaSubject = Pick<
  Incident,
  | 'title'
  | 'service'
  | 'source'
  | 'startedAt'
  | 'errorCount'
  | 'suppressedCount'
  | 'evidence'
  | 'suspectCommits'
  | 'similarIncidents'
>;

/** Builds the model input from an incident's stored evidence. Exported for tests. */
export function toRcaInput(incident: RcaSubject): RcaInput {
  const cause = likelyCause(incident.suspectCommits);
  return {
    incident: {
      title: incident.title,
      service: incident.service,
      source: incident.source,
      startedAt: incident.startedAt.toISOString(),
      errorCount: incident.errorCount,
      signalSummary:
        incident.source === 'monitor'
          ? 'Uptime checks failed twice in a row'
          : `${incident.errorCount} error log lines, ${incident.suppressedCount} duplicate alert(s) suppressed`,
    },
    evidence: incident.evidence.map((e) => ({
      ref: e.ref,
      level: e.level,
      message: e.message,
      count: e.count,
      firstSeen: e.firstSeen,
      stack: e.stack,
    })),
    commits: incident.suspectCommits.map((c) => ({
      ref: c.ref,
      sha: c.sha,
      message: c.message,
      author: c.author,
      minutesBeforeIncident: c.minutesBeforeIncident,
      score: c.score,
      likely: c === cause,
      reasons: c.reasons,
      files: c.files.map((f) => f.filename),
      diffExcerpt: c.diffExcerpt,
    })),
    similar: incident.similarIncidents.map((s) => ({
      ref: s.ref,
      title: s.title,
      similarity: s.similarity,
      message: s.message,
      resolution: s.resolution,
    })),
  };
}

/** Generates (or regenerates) the AI root-cause report for an incident. */
@Injectable()
export class RcaService {
  private readonly logger = new Logger(RcaService.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    private readonly ai: AiService,
    private readonly regions: AiRegionService,
    private readonly gate: RegionGate,
    private readonly timeline: TimelineService,
    private readonly live: LivePublisher,
    private readonly notifier: NotifierService,
  ) {}

  /** Handles incident.rca_requested. Never throws for model failures: they are stored and shown with "Retry". */
  async generate(
    event: EventEnvelope<'incident.rca_requested'>,
  ): Promise<void> {
    const { incidentId, force, requestedBy, country } = event.payload;
    const incident = await this.incidents.findOne({
      where: { id: incidentId },
    });
    if (!incident) return;
    if (incident.rcaStatus === RcaStatus.READY && !force) return;
    const project = await this.projects.findOne({
      where: { id: incident.projectId },
      select: { id: true, isDemo: true },
    });

    const input = toRcaInput(incident);
    const demo = project?.isDemo ?? false;
    const region = country
      ? this.gate.verdict(country)
      : await this.regions.forIncident(incident);
    if (demo && !region.live && (await this.useSavedReport(incident, input)))
      return;

    const result = await this.ai.generateRca(input, { demo, region });
    if (result.status === 'ready') {
      const severity = result.report.severity as IncidentSeverity;
      await this.incidents.update(
        { id: incident.id },
        {
          rcaStatus: RcaStatus.READY,
          rca: result.report,
          rcaModel: result.model,
          rcaError: null,
          rcaLatencyMs: result.latencyMs,
          rcaGeneratedAt: new Date(),
          severity:
            incident.status === IncidentStatus.RESOLVED
              ? incident.severity
              : severity,
        },
      );
      await this.timeline.add(
        incident.id,
        'rca_ready',
        `Root-cause report ready (${result.report.confidence} confidence, ${result.model}, ${(result.latencyMs / 1000).toFixed(1)}s)`,
        {
          model: result.model,
          latencyMs: result.latencyMs,
          attempts: result.attempts,
          requestedBy,
        },
      );
      await this.live.publish(incident.projectId, {
        type: 'INCIDENT_UPDATED',
        incidentId: incident.id,
        stage: 'rca_ready',
      });
      if (incident.notifiedAt) {
        await this.notifier.notify(
          { ...incident, rca: result.report },
          'rca_ready',
        );
      }
      return;
    }

    const message =
      result.status === 'failed'
        ? result.error
        : demo && !region.live
          ? DEMO_AI_OFF
          : result.reason;
    await this.incidents.update(
      { id: incident.id },
      {
        rcaStatus:
          result.status === 'failed' ? RcaStatus.FAILED : RcaStatus.SKIPPED,
        rcaError: message.slice(0, 300),
      },
    );
    await this.timeline.add(incident.id, 'rca_failed', message, {
      attempts: result.status === 'failed' ? result.attempts : [],
      requestedBy,
    });
    await this.live.publish(incident.projectId, {
      type: 'INCIDENT_UPDATED',
      incidentId: incident.id,
      stage: 'rca_failed',
    });
    this.logger.warn(`RCA for ${incident.id} not generated: ${message}`);
  }

  /** Attaches the saved demo report, labelled as such, if it fits the incident. */
  private async useSavedReport(
    incident: Incident,
    input: RcaInput,
  ): Promise<boolean> {
    const saved = savedDemoReport(input);
    if (!saved) return false;
    await this.incidents.update(
      { id: incident.id },
      {
        rcaStatus: RcaStatus.READY,
        rca: saved.report,
        rcaModel: `saved report, ${saved.model}, ${saved.writtenOn}`.slice(
          0,
          80,
        ),
        rcaError: `Saved report, written by Gemini for an earlier run of this simulation. ${DEMO_AI_OFF}`,
        rcaLatencyMs: null,
        rcaGeneratedAt: new Date(),
        severity: saved.report.severity as IncidentSeverity,
      },
    );
    await this.timeline.add(
      incident.id,
      'rca_ready',
      `Saved root-cause report shown, no AI call made (${saved.model}, ${saved.writtenOn})`,
      { model: saved.model, saved: true },
    );
    await this.live.publish(incident.projectId, {
      type: 'INCIDENT_UPDATED',
      incidentId: incident.id,
      stage: 'rca_ready',
    });
    return true;
  }
}
