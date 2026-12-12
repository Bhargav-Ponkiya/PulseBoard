import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from './base.entity';
import { Project } from './project.entity';

export enum ChannelType {
  DISCORD = 'discord',
  SLACK = 'slack',
  WEBHOOK = 'webhook',
}

@Entity('alert_channels')
export class AlertChannel extends BaseEntity {
  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 16 })
  type: ChannelType;

  @Column({ type: 'text' })
  webhookUrl: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  lastDeliveryAt: Date | null;

  /** HTTP status of the last delivery, or null when it failed before a response. */
  @Column({ type: 'int', nullable: true })
  lastDeliveryStatus: number | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  lastDeliveryError: string | null;

  @ManyToOne(() => Project, (project) => project.alertChannels, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'projectId' })
  project: Project;
}
