/** API response types, mirroring the gateway. */

export interface User {
  id: string;
  email: string;
  name: string;
  isDemo: boolean;
  createdAt?: string;
}

export interface AuthResult {
  accessToken: string;
  accessTokenExpiresIn: number;
  user: User;
}

export interface DemoSession extends AuthResult {
  projectId: string;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  githubRepo: string | null;
  apiKeyPrefix: string | null;
  apiKeyCreatedAt: string | null;
  webhookConfigured: boolean;
  lastPushAt: string | null;
  alertErrorThreshold: number;
  alertWindowSeconds: number;
  isDemo: boolean;
  createdAt: string;
}

export interface RevealedSecret {
  value: string;
  shownOnce: true;
}

/** A read-only token for AI assistants; the secret part is shown only when created. */
export interface McpToken {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';
export type Severity = 'critical' | 'major' | 'minor';
export type RcaStatus = 'pending' | 'ready' | 'failed' | 'skipped';

export interface IncidentSummary {
  id: string;
  title: string;
  service: string;
  status: IncidentStatus;
  severity: Severity;
  source: 'error_rate' | 'monitor';
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  suppressedCount: number;
  errorCount: number;
  rcaStatus: RcaStatus;
  rcaSummary: string | null;
  rcaConfidence: string | null;
  topSuspect: { sha: string; author: string; score: number } | null;
}

export interface EvidenceItem {
  ref: string;
  fingerprint: string;
  service: string;
  level: string;
  message: string;
  count: number;
  firstSeen: string;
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
  /** The likely cause. Missing on incidents from before this was decided. */
  likely?: boolean;
  reasons: string[];
  files: Array<{ filename: string; additions: number; deletions: number; status: string }>;
  diffExcerpt: string | null;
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
  severity: Severity;
}

export type TimelineType =
  | 'opened'
  | 'evidence_collected'
  | 'commits_correlated'
  | 'similar_found'
  | 'rca_ready'
  | 'rca_failed'
  | 'rca_retry_requested'
  | 'alerts_suppressed'
  | 'notified'
  | 'acknowledged'
  | 'resolved'
  | 'reopened'
  | 'note';

export interface TimelineEvent {
  id: string;
  type: TimelineType;
  message: string;
  actor: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface IncidentDetail extends Omit<IncidentSummary, 'rcaSummary' | 'rcaConfidence' | 'topSuspect'> {
  projectId: string;
  monitorId: string | null;
  correlationId: string | null;
  resolvedReason: string | null;
  topFingerprint: string | null;
  evidence: EvidenceItem[];
  suspectCommits: SuspectCommit[];
  similarIncidents: SimilarIncident[];
  rca: RcaReport | null;
  rcaModel: string | null;
  rcaError: string | null;
  rcaLatencyMs: number | null;
  rcaGeneratedAt: string | null;
  notifiedAt: string | null;
  timeline: TimelineEvent[];
}

export type ServiceHealth = 'incident' | 'down' | 'degraded' | 'healthy' | 'no_data';
export type MonitorStatus = 'UP' | 'DOWN' | 'PENDING' | 'PAUSED';

export interface Overview {
  generatedAt: string;
  overall: ServiceHealth;
  services: Array<{
    name: string;
    health: ServiceHealth;
    logs15m: number;
    errors15m: number;
    monitors: Array<{ id: string; name: string; status: MonitorStatus }>;
    activeIncidentId: string | null;
  }>;
  activeIncidents: IncidentSummary[];
  last7d: { incidents: number; resolved: number; meanTimeToResolveMinutes: number | null };
  last24h: { logs: number; errors: number };
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface LogLine {
  id: string;
  service: string;
  level: LogLevel;
  message: string;
  fingerprint: string;
  metadata?: Record<string, unknown>;
  traceId?: string | null;
  timestamp: string;
}

export interface ErrorGroup {
  fingerprint: string;
  service: string;
  sampleMessage: string;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  incidents: number;
  embedded: boolean;
  similarity?: number;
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
  stats: {
    windowHours: number;
    checks: number;
    uptimePercent: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    lastCheckedAt: string | null;
    lastLatencyMs: number | null;
    series: Array<{ t: string; latencyMs: number; status: 'UP' | 'DOWN' }>;
  };
}

export type ChannelType = 'discord' | 'slack' | 'webhook';

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  webhookHost: string;
  isActive: boolean;
  lastDeliveryAt: string | null;
  lastDeliveryStatus: number | null;
  lastDeliveryError: string | null;
  createdAt: string;
}

export interface PlatformStatus {
  generatedAt: string;
  services: Array<{ name: string; status: 'ok' | 'degraded' | 'down'; latencyMs: number | null; detail: string | null }>;
  dependencies: Array<{ name: string; ok: boolean; latencyMs: number; error?: string }>;
  ai: { available: boolean; embeddingModel: string; vectorSearch: 'atlas' | 'fallback' | 'unknown' };
}

/** Whether AI may run for this visitor, and one plain line saying why not. */
export interface Region {
  country: string | null;
  live: boolean;
  reason: 'allowed' | 'paid_only' | 'unavailable' | 'unknown';
  notice: string | null;
}

export interface DemoStatus {
  enabled: boolean;
  projectId: string | null;
  lastResetAt: string | null;
  nextResetAt: string | null;
  simulationRunning: boolean;
  aiAvailable: boolean;
}

export interface SimulationTicket {
  simulationId: string;
  service: string;
  errorsToSend: number;
  threshold: number;
  expectedSuppressed: number;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Events received over the live stream (mirrors libs/contracts/src/live-events.ts). */
export type LiveEvent =
  | { type: 'LOGS'; logs: LogLine[] }
  | { type: 'METRIC'; monitorId: string; service: string; status: 'UP' | 'DOWN'; latencyMs: number; statusCode: number; checkedAt: string }
  | { type: 'INCIDENT_OPENED'; incidentId: string; service: string; title: string; startedAt: string }
  | { type: 'INCIDENT_UPDATED'; incidentId: string; stage: 'evidence' | 'commits' | 'similar' | 'rca_ready' | 'rca_failed' | 'acknowledged' }
  | { type: 'ALERT_SUPPRESSED'; incidentId: string | null; service: string; suppressedCount: number }
  | { type: 'INCIDENT_RESOLVED'; incidentId: string; service: string; reason: string }
  | { type: 'SIMULATION'; simulationId: string; stage: 'started' | 'commit_pushed' | 'errors_streaming' | 'finished'; service: string };
