import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IncidentEvent, IncidentEventType } from '@app/database';

/** Pipeline stages recorded at most once per incident (safe under redelivery). */
const ONCE_PER_INCIDENT: ReadonlySet<IncidentEventType> = new Set([
  'opened',
  'evidence_collected',
  'commits_correlated',
  'similar_found',
  'notified',
]);

@Injectable()
export class TimelineService {
  constructor(
    @InjectRepository(IncidentEvent)
    private readonly events: Repository<IncidentEvent>,
  ) {}

  /** Appends a timeline entry; one-time stages are skipped if already present. */
  async add(
    incidentId: string,
    type: IncidentEventType,
    message: string,
    data: Record<string, unknown> = {},
    actor = 'alert-service',
  ): Promise<void> {
    if (ONCE_PER_INCIDENT.has(type)) {
      const exists = await this.events.exists({ where: { incidentId, type } });
      if (exists) return;
    }
    await this.events.save(
      this.events.create({
        incidentId,
        type,
        message: message.slice(0, 500),
        actor,
        data,
      }),
    );
  }
}
