import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from './base.entity';
import { Project } from './project.entity';

export enum MonitorType {
  HTTP = 'http',
}

export enum MonitorStatus {
  UP = 'UP',
  DOWN = 'DOWN',
  PENDING = 'PENDING',
}

@Entity('monitors')
export class Monitor extends BaseEntity {
  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  /** Service name this monitor belongs to; incidents are grouped by service. */
  @Column({ type: 'varchar', length: 100, default: 'default' })
  service: string;

  @Column({ type: 'varchar', length: 500 })
  url: string;

  @Column({ type: 'varchar', length: 16, default: MonitorType.HTTP })
  type: MonitorType;

  @Column({ type: 'int', default: 300 })
  intervalSeconds: number;

  @Column({ type: 'int', default: 200 })
  expectedStatus: number;

  @Column({ type: 'int', default: 10000 })
  timeoutMs: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'varchar', length: 16, default: MonitorStatus.PENDING })
  currentStatus: MonitorStatus;

  @Column({ type: 'int', nullable: true })
  lastLatencyMs: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastCheckedAt: Date | null;

  @ManyToOne(() => Project, (project) => project.monitors, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'projectId' })
  project: Project;
}
