import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Request } from 'express';
import { Repository } from 'typeorm';
import {
  CryptoService,
  hmacSha256,
  Public,
  RateLimit,
  safeEqual,
} from '@app/common';
import { Commit, Project } from '@app/database';

interface PushPayload {
  ref?: string;
  repository?: { full_name?: string };
  commits?: Array<{
    id: string;
    message: string;
    timestamp: string;
    url: string;
    author: { name?: string; username?: string };
    added?: string[];
    removed?: string[];
    modified?: string[];
  }>;
  sender?: { avatar_url?: string; login?: string };
}

/**
 * Receives GitHub push webhooks. The X-Hub-Signature-256 header is verified
 * (HMAC-SHA256 of the raw body with the project's secret, constant-time
 * compare) before anything is parsed or stored.
 */
@Injectable()
export class GithubWebhookService {
  private readonly logger = new Logger(GithubWebhookService.name);

  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(Commit) private readonly commits: Repository<Commit>,
    private readonly crypto: CryptoService,
  ) {}

  /** Verifies and processes one delivery. Returns how many commits were stored. */
  async handle(
    projectId: string,
    event: string | undefined,
    signature: string | undefined,
    raw: Buffer | undefined,
  ): Promise<{ ok: true; stored: number; event: string }> {
    const project = await this.projects.findOne({
      where: { id: projectId },
      select: { id: true, githubRepo: true, githubWebhookSecret: true },
    });
    if (!project?.githubWebhookSecret)
      throw new NotFoundException('No webhook is configured for this project');
    if (!raw || !signature?.startsWith('sha256='))
      throw new UnauthorizedException('Missing signature');
    const expected = `sha256=${hmacSha256(this.crypto.decrypt(project.githubWebhookSecret), raw)}`;
    if (!safeEqual(signature, expected))
      throw new UnauthorizedException('Invalid signature');

    if (event === 'ping') return { ok: true, stored: 0, event };
    if (event !== 'push')
      return { ok: true, stored: 0, event: event ?? 'unknown' };

    let payload: PushPayload;
    try {
      payload = JSON.parse(raw.toString('utf8')) as PushPayload;
    } catch {
      throw new BadRequestException('Body is not JSON');
    }
    const branch = payload.ref?.replace('refs/heads/', '') ?? null;
    const rows = (payload.commits ?? []).slice(0, 100).map((c) => {
      const files = [
        ...(c.added ?? []).map((f) => ({
          filename: f,
          status: 'added',
          additions: 0,
          deletions: 0,
          patch: null,
        })),
        ...(c.modified ?? []).map((f) => ({
          filename: f,
          status: 'modified',
          additions: 0,
          deletions: 0,
          patch: null,
        })),
        ...(c.removed ?? []).map((f) => ({
          filename: f,
          status: 'removed',
          additions: 0,
          deletions: 0,
          patch: null,
        })),
      ].slice(0, 100);
      return {
        projectId,
        sha: c.id,
        message: c.message.slice(0, 1000),
        author: c.author.username ?? c.author.name ?? 'unknown',
        authorAvatarUrl:
          c.author.username && payload.sender?.login === c.author.username
            ? (payload.sender.avatar_url ?? null)
            : null,
        url: c.url,
        branch,
        committedAt: new Date(c.timestamp),
        files,
        additions: 0,
        deletions: 0,
        source: 'webhook' as const,
      };
    });
    if (rows.length > 0) {
      await this.commits
        .createQueryBuilder()
        .insert()
        .values(rows)
        .orIgnore()
        .execute();
    }
    await this.projects.update(
      { id: projectId },
      {
        lastPushAt: new Date(),
        ...(project.githubRepo
          ? {}
          : { githubRepo: payload.repository?.full_name ?? null }),
      },
    );
    this.logger.log(
      `Stored ${rows.length} commit(s) from push to ${branch ?? 'unknown branch'}`,
    );
    return { ok: true, stored: rows.length, event };
  }
}

@Controller('webhooks/github')
export class GithubWebhookController {
  constructor(private readonly webhooks: GithubWebhookService) {}

  /** GitHub push webhook endpoint (configure with content type application/json). */
  @Public()
  @RateLimit({ name: 'webhooks:github', limit: 120, windowSeconds: 60 })
  @Post(':projectId')
  @HttpCode(HttpStatus.OK)
  receive(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Headers('x-github-event') event: string | undefined,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Req() req: RawBodyRequest<Request>,
  ): Promise<{ ok: true; stored: number; event: string }> {
    return this.webhooks.handle(projectId, event, signature, req.rawBody);
  }
}
