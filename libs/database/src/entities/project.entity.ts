import { Column, Entity, JoinColumn, ManyToOne, OneToMany } from 'typeorm';
import { AlertChannel } from './alert-channel.entity';
import { BaseEntity } from './base.entity';
import { Incident } from './incident.entity';
import { Monitor } from './monitor.entity';
import { User } from './user.entity';

@Entity('projects')
export class Project extends BaseEntity {
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  slug: string;

  @Column({
    type: 'varchar',
    length: 200,
    nullable: true,
    comment: 'owner/repo format',
  })
  githubRepo: string | null;

  /** SHA-256 of the ingest API key. The key itself is shown once and never stored. */
  @Column({
    type: 'varchar',
    length: 64,
    nullable: true,
    unique: true,
    select: false,
  })
  apiKeyHash: string | null;

  /** First characters of the key, for display ("pb_live_AbCd…"). */
  @Column({ type: 'varchar', length: 16, nullable: true })
  apiKeyPrefix: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  apiKeyCreatedAt: Date | null;

  /** AES-256-GCM encrypted secret used to verify GitHub push webhooks. */
  @Column({ type: 'text', nullable: true, select: false })
  githubWebhookSecret: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastPushAt: Date | null;

  /** Errors from one service within the window that open an incident. */
  @Column({ type: 'int', default: 5 })
  alertErrorThreshold: number;

  @Column({ type: 'int', default: 60 })
  alertWindowSeconds: number;

  @Column({ type: 'boolean', default: false })
  isDemo: boolean;

  @ManyToOne(() => User, (user) => user.projects, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @OneToMany(() => Monitor, (monitor) => monitor.project)
  monitors: Monitor[];

  @OneToMany(() => AlertChannel, (channel) => channel.project)
  alertChannels: AlertChannel[];

  @OneToMany(() => Incident, (incident) => incident.project)
  incidents: Incident[];
}
