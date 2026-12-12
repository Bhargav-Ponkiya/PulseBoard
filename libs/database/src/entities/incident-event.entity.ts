import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Incident } from './incident.entity';

export type IncidentEventType =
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

/** One entry in an incident's timeline. */
@Entity('incident_events')
@Index('idx_incident_events_incident', ['incidentId', 'createdAt'])
export class IncidentEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  incidentId: string;

  @Column({ type: 'varchar', length: 32 })
  type: IncidentEventType;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  /** "system", a service name, or the user's display name. */
  @Column({ type: 'varchar', length: 100, default: 'system' })
  actor: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  data: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Incident, (incident) => incident.events, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'incidentId' })
  incident: Incident;
}
