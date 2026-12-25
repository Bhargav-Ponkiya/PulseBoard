import { z } from 'zod';

/**
 * Message contracts shared by every PulseBoard service.
 *
 * Every message on the bus is an {@link EventEnvelope}: a stable id (used as the
 * idempotency key), a type, a correlation id that follows one chain of work
 * across services, and a typed payload validated at the consumer boundary.
 */

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'fatal'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const INCIDENT_SOURCES = ['error_rate', 'monitor'] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

const isoDate = z.coerce.date();
const uuid = z.string().uuid();
const serviceName = z.string().min(1).max(100);

export const metricRecordedSchema = z.object({
  monitorId: uuid,
  projectId: uuid,
  service: serviceName,
  status: z.enum(['UP', 'DOWN']),
  statusCode: z.number().int().min(0).max(599),
  latencyMs: z.number().int().min(0),
  errorCode: z.string().max(64).nullable(),
  checkedAt: isoDate,
});
export type MetricRecorded = z.infer<typeof metricRecordedSchema>;

export const logEntrySchema = z.object({
  service: serviceName,
  level: z.enum(LOG_LEVELS),
  message: z.string().min(1).max(4000),
  metadata: z.record(z.string(), z.unknown()).default({}),
  traceId: z.string().max(128).nullable().default(null),
  timestamp: isoDate,
});
export type LogEntry = z.infer<typeof logEntrySchema>;

/** A batch of up to 100 log lines from one project. */
export const logReceivedSchema = z.object({
  projectId: uuid,
  logs: z.array(logEntrySchema).min(1).max(100),
});
export type LogReceived = z.infer<typeof logReceivedSchema>;

export const incidentTriggeredSchema = z.object({
  projectId: uuid,
  service: serviceName,
  source: z.enum(INCIDENT_SOURCES),
  monitorId: uuid.nullable(),
  startedAt: isoDate,
  /** Signal that crossed the threshold, for the incident header and the RCA prompt. */
  signal: z.object({
    errorCount: z.number().int().min(0),
    windowSeconds: z.number().int().min(1),
    threshold: z.number().int().min(1),
    topFingerprint: z.string().max(64).nullable(),
    sampleMessage: z.string().max(4000).nullable(),
    errorCode: z.string().max(64).nullable(),
  }),
});
export type IncidentTriggered = z.infer<typeof incidentTriggeredSchema>;

export const alertSuppressedSchema = z.object({
  projectId: uuid,
  service: serviceName,
  /** Absolute count of suppressed duplicates for the active incident (idempotent). */
  suppressedCount: z.number().int().min(1),
  triggerEventId: uuid,
  source: z.enum(INCIDENT_SOURCES),
  at: isoDate,
});
export type AlertSuppressed = z.infer<typeof alertSuppressedSchema>;

export const incidentResolvedSchema = z.object({
  projectId: uuid,
  service: serviceName,
  monitorId: uuid.nullable(),
  /** Set when a specific incident is resolved (by a user or the demo reset). */
  incidentId: uuid.nullable().default(null),
  actor: z.string().max(100).default('system'),
  reason: z.enum(['monitor_recovered', 'quiet_period', 'user', 'demo_reset']),
  resolvedAt: isoDate,
});
export type IncidentResolved = z.infer<typeof incidentResolvedSchema>;

export const rcaRequestedSchema = z.object({
  projectId: uuid,
  incidentId: uuid,
  requestedBy: z.string().max(100),
  /** Regenerate even if a report already exists. */
  force: z.boolean().default(false),
  /** Verified country of the person who asked; null when the pipeline asked. */
  country: z.string().length(2).nullable().default(null),
});
export type RcaRequested = z.infer<typeof rcaRequestedSchema>;

export const monitorConfigSchema = z.object({
  id: uuid,
  projectId: uuid,
  name: z.string().max(100),
  service: serviceName,
  url: z.string().url(),
  intervalSeconds: z.number().int().min(10),
  expectedStatus: z.number().int(),
  timeoutMs: z.number().int().min(100),
  isActive: z.boolean(),
});
export type MonitorConfig = z.infer<typeof monitorConfigSchema>;

export const monitorConfigChangedSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('upsert'), monitor: monitorConfigSchema }),
  z.object({ action: z.literal('delete'), monitorId: uuid }),
  z.object({ action: z.literal('check_now'), monitor: monitorConfigSchema }),
]);
export type MonitorConfigChanged = z.infer<typeof monitorConfigChangedSchema>;

/** Registry of every event type and its payload schema. */
export const EVENT_SCHEMAS = {
  'metric.recorded': metricRecordedSchema,
  'log.received': logReceivedSchema,
  'incident.triggered': incidentTriggeredSchema,
  'incident.alert_suppressed': alertSuppressedSchema,
  'incident.resolved': incidentResolvedSchema,
  'incident.rca_requested': rcaRequestedSchema,
  'monitor.config_changed': monitorConfigChangedSchema,
} as const;

export type EventType = keyof typeof EVENT_SCHEMAS;
/** Payload as consumers see it (after validation and defaults). */
export type EventPayload<T extends EventType> = z.infer<
  (typeof EVENT_SCHEMAS)[T]
>;
/** Payload as publishers may write it (fields with defaults are optional). */
export type EventInput<T extends EventType> = z.input<
  (typeof EVENT_SCHEMAS)[T]
>;
