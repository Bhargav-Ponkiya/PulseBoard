import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { getCorrelationId, RateLimiter } from '@app/common';
import { Commit } from '@app/database';
import { EventPublisher } from '@app/rabbitmq';
import {
  ApiKeyGuard,
  ApiKeyProject,
  RequestWithProject,
} from './api-key.guard';
import { IngestCommitsDto } from './dto/ingest-commits.dto';
import { IngestLogsDto } from './dto/ingest-logs.dto';

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

@Controller('ingest')
@UseGuards(ApiKeyGuard)
export class IngestController {
  constructor(
    private readonly publisher: EventPublisher,
    private readonly limiter: RateLimiter,
    private readonly config: ConfigService,
    @InjectRepository(Commit) private readonly commits: Repository<Commit>,
  ) {}

  /** Accepts up to 100 log lines and queues them for storage and alerting (202). */
  @Post('logs')
  @HttpCode(HttpStatus.ACCEPTED)
  async ingestLogs(
    @Req() req: RequestWithProject,
    @Body() dto: IngestLogsDto,
  ): Promise<{
    accepted: number;
    eventId: string;
    correlationId: string | undefined;
  }> {
    const project = this.projectOf(req);
    // Fail fast: a publish during an outage would hang until the broker returns.
    if (!this.publisher.isConnected())
      throw new ServiceUnavailableException(
        'The message queue is unavailable. Nothing was stored; retry in a few seconds.',
      );
    await this.limiter.consume(
      `ingest:req:${project.id}`,
      this.config.get<number>('INGEST_RATE_PER_MINUTE') ?? 600,
      60,
      'Ingest rate limit reached for this project. Batch logs (up to 100 per request) or slow down.',
    );
    const day = new Date().toISOString().slice(0, 10);
    await this.limiter.consume(
      `ingest:day:${project.id}:${day}`,
      this.config.get<number>('INGEST_DAILY_REQUESTS_PER_PROJECT') ?? 2000,
      86400,
      'Daily ingest quota reached for this project.',
    );

    const now = Date.now();
    const envelope = await this.publisher.publish('log.received', {
      projectId: project.id,
      logs: dto.logs.map((log) => {
        const parsed = log.timestamp ? Date.parse(log.timestamp) : now;
        return {
          service: log.service ?? 'default',
          level: log.level,
          message: log.message,
          metadata: log.metadata ?? {},
          traceId: log.traceId ?? null,
          timestamp: new Date(Math.min(parsed, now + MAX_CLOCK_SKEW_MS)),
        };
      }),
    });
    return {
      accepted: dto.logs.length,
      eventId: envelope.id,
      correlationId: getCorrelationId(),
    };
  }

  /** Records deployed commits for correlation (for CI outside GitHub). Duplicates are ignored. */
  @Post('commits')
  @HttpCode(HttpStatus.ACCEPTED)
  async ingestCommits(
    @Req() req: RequestWithProject,
    @Body() dto: IngestCommitsDto,
  ): Promise<{ stored: number }> {
    const project = this.projectOf(req);
    await this.limiter.consume(`ingest:commits:${project.id}`, 60, 60);
    const rows = dto.commits.map((c) => {
      const files = (c.files ?? []).map((f) => ({
        filename: f.filename,
        status: f.status,
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch ? f.patch.slice(0, 4000) : null,
      }));
      return {
        projectId: project.id,
        sha: c.sha.toLowerCase(),
        message: c.message,
        author: c.author,
        authorAvatarUrl: null,
        url: c.url ?? null,
        branch: c.branch ?? null,
        committedAt: new Date(c.committedAt),
        files,
        additions: files.reduce((sum, f) => sum + f.additions, 0),
        deletions: files.reduce((sum, f) => sum + f.deletions, 0),
        source: 'api' as const,
      };
    });
    const result = await this.commits
      .createQueryBuilder()
      .insert()
      .values(rows)
      .orIgnore()
      .returning(['id'])
      .execute();
    return { stored: result.identifiers.filter(Boolean).length };
  }

  private projectOf(req: RequestWithProject): ApiKeyProject {
    if (!req.project) throw new Error('ApiKeyGuard did not attach a project');
    return req.project;
  }
}
