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

/** A read-only token that lets an AI assistant read one project over MCP. Revoking deletes the row. */
@Entity('mcp_tokens')
@Index('idx_mcp_tokens_project', ['projectId'])
export class McpToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  /** What the owner called it, e.g. "Work laptop". */
  @Column({ type: 'varchar', length: 60 })
  name: string;

  /** SHA-256 of the token. The token itself is shown once and never stored. */
  @Column({ type: 'varchar', length: 64, unique: true, select: false })
  tokenHash: string;

  /** First characters of the token, for display ("pb_mcp_AbCd…"). */
  @Column({ type: 'varchar', length: 16 })
  tokenPrefix: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;
}
