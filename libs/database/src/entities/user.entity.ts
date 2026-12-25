import { Column, Entity, OneToMany } from 'typeorm';
import { BaseEntity } from './base.entity';
import { Project } from './project.entity';

@Entity('users')
export class User extends BaseEntity {
  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  passwordHash: string | null;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  githubUsername: string | null;

  @Column({
    type: 'text',
    nullable: true,
    select: false,
    comment: 'AES-256-GCM encrypted',
  })
  githubAccessToken: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  refreshTokenHash: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** The shared, read-only demo account. */
  @Column({ type: 'boolean', default: false })
  isDemo: boolean;

  /**
   * Country of the latest sign-in or session refresh, as seen by the website's
   * host. Decides whether background AI work may run for this person's projects.
   */
  @Column({ type: 'varchar', length: 2, nullable: true })
  country: string | null;

  @OneToMany(() => Project, (project) => project.user)
  projects: Project[];
}
