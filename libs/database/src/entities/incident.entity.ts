import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import { BaseEntity } from './base.entity';
import { IncidentEvent } from './incident-event.entity';
import { Project } from './project.entity';

export enum IncidentStatus {
  OPEN = 'open',
  ACKNOWLEDGED = 'acknowledged',
  RESOLVED = 'resolved',
}

export enum IncidentSeverity {
  CRITICAL = 'critical',
  MAJOR = 'major',
  MINOR = 'minor',
}

export enum RcaStatus {
  PENDING = 'pending',
  READY = 'ready',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

/** One grouped error signature attached to an incident as evidence. */
export interface EvidenceItem {
  ref: string;
  fingerprint: string;
  service: string;
  level: string;
  message: string;
  count: number;
  firstSeen: string;
  /** Third occurrence in the evidence window: a stray earlier error doesn't count as the start. */
  began?: string;
  lastSeen: string;
  sampleLogId: string;
  stack: string | null;
  filePaths: string[];
}

export interface SuspectCommit {
  ref: string;
  sha: string;
  message: string;
  author: string;
  authorAvatarUrl: string | null;
  url: string | null;
  committedAt: string;
  minutesBeforeIncident: number;
  score: number;
  /** The likely cause, by evidence and not only by timing. Missing on incidents from before this was decided. */
  likely?: boolean;
  reasons: string[];
  files: Array<{
    filename: string;
    additions: number;
    deletions: number;
    status: string;
  }>;
  diffExcerpt: string | null;
}

/**
 * The commit named as the likely cause, if any. Incidents from before that was
 * decided always named their first suspect.
 */
export function likelyCause(suspects: SuspectCommit[]): SuspectCommit | null {
  return suspects.find((c) => c.likely ?? c.ref === 'C1') ?? null;
}

export interface SimilarIncident {
  ref: string;
  incidentId: string | null;
  title: string;
  similarity: number;
  message: string;
  occurredAt: string;
  resolution: string | null;
  method: 'exact_signature' | 'atlas_vector_search' | 'cosine_fallback';
}

export interface RcaReport {
  summary: string;
  probableCause: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceReason: string;
  citedEvidence: Array<{ ref: string; why: string }>;
  suspectCommitSha: string | null;
  immediateFix: string;
  followUps: string[];
  severity: 'critical' | 'major' | 'minor';
}

@Entity('incidents')
@Index('idx_incidents_project_started', ['projectId', 'startedAt'])
export class Incident extends BaseEntity {
  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid', nullable: true })
  monitorId: string | null;

  @Column({ type: 'varchar', length: 100 })
  service: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 16, default: IncidentStatus.OPEN })
  status: IncidentStatus;

  @Column({ type: 'varchar', length: 16, default: IncidentSeverity.MAJOR })
  severity: IncidentSeverity;

  /** What opened it: an error-rate threshold or a failing uptime monitor. */
  @Column({ type: 'varchar', length: 16 })
  source: 'error_rate' | 'monitor';

  /** Id of the incident.triggered event; unique, so redelivery cannot open a second incident. */
  @Column({ type: 'uuid', unique: true })
  triggerEventId: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  correlationId: string | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  acknowledgedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  resolvedReason: string | null;

  /** Further alerts for the same service that were folded into this incident. */
  @Column({ type: 'int', default: 0 })
  suppressedCount: number;

  @Column({ type: 'int', default: 0 })
  errorCount: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  topFingerprint: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  evidence: EvidenceItem[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  suspectCommits: SuspectCommit[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  similarIncidents: SimilarIncident[];

  @Column({ type: 'varchar', length: 16, default: RcaStatus.PENDING })
  rcaStatus: RcaStatus;

  @Column({ type: 'jsonb', nullable: true })
  rca: RcaReport | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  rcaModel: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  rcaError: string | null;

  @Column({ type: 'int', nullable: true })
  rcaLatencyMs: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  rcaGeneratedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  notifiedAt: Date | null;

  @ManyToOne(() => Project, (project) => project.incidents, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @OneToMany(() => IncidentEvent, (event) => event.incident)
  events: IncidentEvent[];
}
