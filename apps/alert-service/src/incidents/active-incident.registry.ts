import { Injectable } from '@nestjs/common';

export interface TrackedIncident {
  id: string;
  projectId: string;
  service: string;
}

/**
 * In-memory list of unresolved error-rate incidents, used by the quiet-period
 * check so it needs no database query per minute (lets free Postgres sleep).
 * Rebuilt from Postgres at startup.
 */
@Injectable()
export class ActiveIncidentRegistry {
  private readonly incidents = new Map<string, TrackedIncident>();

  /** Starts tracking an incident. */
  track(incident: TrackedIncident): void {
    this.incidents.set(incident.id, {
      id: incident.id,
      projectId: incident.projectId,
      service: incident.service,
    });
  }

  /** Stops tracking an incident. */
  untrack(incidentId: string): void {
    this.incidents.delete(incidentId);
  }

  /** Snapshot of tracked incidents. */
  list(): TrackedIncident[] {
    return [...this.incidents.values()];
  }
}
