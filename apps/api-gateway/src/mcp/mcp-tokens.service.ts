import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser, CryptoService, sha256 } from '@app/common';
import { McpToken, Project } from '@app/database';
import { ProjectAccessService } from '../projects/project-access.service';
import { RevealedSecret } from '../projects/projects.service';

export const MCP_TOKEN_PREFIX = 'pb_mcp_';
const MAX_TOKENS_PER_PROJECT = 10;
const LAST_USED_PRECISION_MS = 60_000;

/** What one MCP request may read: a single project, as its owner. */
export interface McpScope {
  projectId: string;
  user: AuthUser;
}

export interface McpTokenView {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

@Injectable()
export class McpTokensService {
  constructor(
    @InjectRepository(McpToken) private readonly tokens: Repository<McpToken>,
    private readonly access: ProjectAccessService,
    private readonly crypto: CryptoService,
  ) {}

  /** Lists a project's tokens, without the secret part. */
  async list(user: AuthUser, projectId: string): Promise<McpTokenView[]> {
    await this.access.require(user, projectId);
    const rows = await this.tokens.find({
      where: { projectId },
      order: { createdAt: 'ASC' },
    });
    return rows.map(toView);
  }

  /** Creates a token and returns it once; only its hash is stored. */
  async create(
    user: AuthUser,
    projectId: string,
    name: string,
  ): Promise<{ token: McpTokenView; secret: RevealedSecret }> {
    await this.access.require(user, projectId);
    const value = this.crypto.generateSignedToken(MCP_TOKEN_PREFIX);
    const saved = await this.tokens.manager.transaction(async (db) => {
      // One creation at a time per project, so parallel requests can't pass the limit together.
      await db.findOne(Project, {
        where: { id: projectId },
        select: { id: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        (await db.count(McpToken, { where: { projectId } })) >=
        MAX_TOKENS_PER_PROJECT
      )
        throw new BadRequestException(
          `A project can have up to ${MAX_TOKENS_PER_PROJECT} tokens. Revoke one you no longer use.`,
        );
      return db.save(
        db.create(McpToken, {
          projectId,
          name,
          tokenHash: sha256(value),
          tokenPrefix: value.slice(0, 12),
          lastUsedAt: null,
        }),
      );
    });
    return { token: toView(saved), secret: { value, shownOnce: true } };
  }

  /** Revokes a token; its next request is refused. */
  async revoke(
    user: AuthUser,
    projectId: string,
    tokenId: string,
  ): Promise<void> {
    await this.access.require(user, projectId);
    const { affected } = await this.tokens.delete({ id: tokenId, projectId });
    if (!affected) throw new NotFoundException('Token not found');
  }

  /** Whether this server issued the token. Needs no database, so made-up tokens cost nothing. */
  wasIssued(token: string): boolean {
    return this.crypto.isSignedToken(MCP_TOKEN_PREFIX, token);
  }

  /**
   * Returns what a token may read, or null if it was revoked. Reads the
   * database every time: a cache would keep a revoked token working.
   */
  async resolve(token: string): Promise<McpScope | null> {
    const row = await this.tokens.findOne({
      where: { tokenHash: sha256(token) },
      relations: { project: { user: true } },
    });
    if (!row?.project.user.isActive) return null;
    const now = new Date();
    if (
      now.getTime() - (row.lastUsedAt?.getTime() ?? 0) >
      LAST_USED_PRECISION_MS
    )
      await this.tokens.update({ id: row.id }, { lastUsedAt: now });
    const { id, email, name, isDemo } = row.project.user;
    return { projectId: row.projectId, user: { id, email, name, isDemo } };
  }
}

function toView(row: McpToken): McpTokenView {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
