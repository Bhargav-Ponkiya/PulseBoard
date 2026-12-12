import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Project } from './project.entity';

export interface CommitFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  /** First lines of the patch, when GitHub provided one. */
  patch: string | null;
}

/** A commit pushed to the project's repository (from the push webhook, the API, or the demo seed). */
@Entity('commits')
@Index('uq_commits_project_sha', ['projectId', 'sha'], { unique: true })
@Index('idx_commits_project_time', ['projectId', 'committedAt'])
export class Commit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'varchar', length: 40 })
  sha: string;

  @Column({ type: 'varchar', length: 1000 })
  message: string;

  @Column({ type: 'varchar', length: 200 })
  author: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  authorAvatarUrl: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  url: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  branch: string | null;

  @Column({ type: 'timestamptz' })
  committedAt: Date;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  files: CommitFile[];

  @Column({ type: 'int', default: 0 })
  additions: number;

  @Column({ type: 'int', default: 0 })
  deletions: number;

  @Column({ type: 'varchar', length: 16 })
  source: 'webhook' | 'api' | 'seed' | 'simulation';

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;
}
