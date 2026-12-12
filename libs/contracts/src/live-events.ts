import { LogLevel } from './events';

/**
 * Events pushed to dashboards over Redis pub/sub (`live:stream:{projectId}`)
 * and then Server-Sent Events. The frontend mirrors these types in
 * `frontend/src/lib/live-events.ts`; keep them in sync.
 */
export const liveChannel = (projectId: string): string =>
  `live:stream:${projectId}`;

export interface LiveLogLine {
  id: string;
  service: string;
  level: LogLevel;
  message: string;
  fingerprint: string;
  timestamp: string;
}

export type LiveEvent =
  | { type: 'LOGS'; logs: LiveLogLine[] }
  | {
      type: 'METRIC';
      monitorId: string;
      service: string;
      status: 'UP' | 'DOWN';
      latencyMs: number;
      statusCode: number;
      checkedAt: string;
    }
  | {
      type: 'INCIDENT_OPENED';
      incidentId: string;
      service: string;
      title: string;
      startedAt: string;
    }
  | {
      type: 'INCIDENT_UPDATED';
      incidentId: string;
      stage:
        | 'evidence'
        | 'commits'
        | 'similar'
        | 'rca_ready'
        | 'rca_failed'
        | 'acknowledged';
    }
  | {
      type: 'ALERT_SUPPRESSED';
      incidentId: string | null;
      service: string;
      suppressedCount: number;
    }
  | {
      type: 'INCIDENT_RESOLVED';
      incidentId: string;
      service: string;
      reason: string;
    }
  | {
      type: 'SIMULATION';
      simulationId: string;
      stage: 'started' | 'commit_pushed' | 'errors_streaming' | 'finished';
      service: string;
    };
