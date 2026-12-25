import {
  Controller,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Model, QueryFilter } from 'mongoose';
import { AiService } from '@app/ai';
import {
  AuthUser,
  CurrentUser,
  RateLimit,
  RegionGate,
  RegionVerdict,
  VisitorRequest,
} from '@app/common';
import { LOG_LEVELS, LogLevel } from '@app/contracts';
import { ErrorSignature, findSimilarSignatures, Log } from '@app/database';
import { ProjectAccessService } from '../projects/project-access.service';

export class ListLogsQuery {
  @IsOptional()
  @Matches(/^[\w.-]{1,100}$/)
  service?: string;

  @IsOptional()
  @IsIn(LOG_LEVELS)
  level?: LogLevel;

  /** Case-insensitive text match on the message. */
  @IsOptional()
  @IsString()
  @Length(1, 200)
  q?: string;

  @IsOptional()
  @Matches(/^[0-9a-f]{16}$/)
  fingerprint?: string;

  /** Cursor: return lines older than this timestamp. */
  @IsOptional()
  @IsISO8601()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class SimilarQuery {
  @IsString()
  @Length(3, 500)
  q: string;
}

export interface LogLine {
  id: string;
  service: string;
  level: string;
  message: string;
  fingerprint: string;
  metadata: Record<string, unknown>;
  traceId: string | null;
  timestamp: string;
}

export interface ErrorGroupView {
  fingerprint: string;
  service: string;
  sampleMessage: string;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  incidents: number;
  embedded: boolean;
}

const escapeRegex = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

@Injectable()
export class LogsService {
  constructor(
    @InjectModel(Log.name) private readonly logs: Model<Log>,
    @InjectModel(ErrorSignature.name)
    private readonly signatures: Model<ErrorSignature>,
    private readonly access: ProjectAccessService,
    private readonly ai: AiService,
    private readonly gate: RegionGate,
  ) {}

  /** Lists log lines, newest first, with filters and a timestamp cursor. */
  async list(
    user: AuthUser,
    projectId: string,
    query: ListLogsQuery,
  ): Promise<{
    items: LogLine[];
    nextCursor: string | null;
    services: string[];
  }> {
    await this.access.require(user, projectId);
    const limit = query.limit ?? 100;
    const filter: QueryFilter<Log> = { projectId };
    if (query.service) filter.service = query.service;
    if (query.level) filter.level = query.level;
    if (query.fingerprint) filter.fingerprint = query.fingerprint;
    if (query.q)
      filter.message = { $regex: escapeRegex(query.q), $options: 'i' };
    if (query.before) filter.timestamp = { $lt: new Date(query.before) };
    const [rows, services] = await Promise.all([
      this.logs
        .find(filter)
        .sort({ timestamp: -1 })
        .limit(limit + 1)
        .lean(),
      this.logs.distinct('service', { projectId }),
    ]);
    const items = rows.slice(0, limit).map((r) => ({
      id: r.ingestId,
      service: r.service,
      level: r.level,
      message: r.message,
      fingerprint: r.fingerprint,
      metadata: r.metadata ?? {},
      traceId: r.traceId,
      timestamp: r.timestamp.toISOString(),
    }));
    return {
      items,
      nextCursor:
        rows.length > limit ? rows[limit - 1].timestamp.toISOString() : null,
      services: services.sort(),
    };
  }

  /** Distinct errors (grouped by fingerprint), most recent first. */
  async errorGroups(
    user: AuthUser,
    projectId: string,
  ): Promise<ErrorGroupView[]> {
    await this.access.require(user, projectId);
    const rows = await this.signatures
      .find({ projectId }, { embedding: 0 })
      .sort({ lastSeen: -1 })
      .limit(100)
      .lean();
    return rows.map((s) => ({
      fingerprint: s.fingerprint,
      service: s.service,
      sampleMessage: s.sampleMessage,
      occurrences: s.occurrences,
      firstSeen: s.firstSeen.toISOString(),
      lastSeen: s.lastSeen.toISOString(),
      incidents: s.incidents.length,
      embedded: s.embeddingModel === this.ai.embeddingModel,
    }));
  }

  /** Semantic search: errors whose meaning is close to the text (vector search). */
  async similar(
    user: AuthUser,
    projectId: string,
    text: string,
    region: RegionVerdict,
  ): Promise<{
    method: string;
    matches: Array<ErrorGroupView & { similarity: number }>;
  }> {
    await this.access.require(user, projectId);
    this.gate.require(region);
    const embedded = await this.ai.embedErrorText(text, region);
    if (!embedded)
      throw new ServiceUnavailableException(
        'Semantic search is unavailable right now (AI not configured or daily limit reached).',
      );
    const result = await findSimilarSignatures(this.signatures, {
      projectId,
      vector: embedded.vector,
      embeddingModel: embedded.model,
      limit: 10,
      minSimilarity: 0.5,
    });
    return {
      method: result.method,
      matches: result.matches.map((m) => ({
        fingerprint: m.fingerprint,
        service: m.service,
        sampleMessage: m.sampleMessage,
        occurrences: 0,
        firstSeen: m.lastSeen.toISOString(),
        lastSeen: m.lastSeen.toISOString(),
        incidents: m.incidents.length,
        embedded: true,
        similarity: m.similarity,
      })),
    };
  }
}

@Controller('projects/:projectId/logs')
export class LogsController {
  constructor(
    private readonly logs: LogsService,
    private readonly gate: RegionGate,
  ) {}

  /** Lists log lines. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() query: ListLogsQuery,
  ): Promise<{
    items: LogLine[];
    nextCursor: string | null;
    services: string[];
  }> {
    return this.logs.list(user, projectId, query);
  }

  /** Lists error groups. */
  @Get('errors')
  errors(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<ErrorGroupView[]> {
    return this.logs.errorGroups(user, projectId);
  }

  /** Semantic search over error groups. */
  @RateLimit({ name: 'logs:similar', limit: 20, windowSeconds: 600 })
  @Get('similar')
  similar(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() query: SimilarQuery,
    @Req() req: VisitorRequest,
  ): Promise<{
    method: string;
    matches: Array<ErrorGroupView & { similarity: number }>;
  }> {
    return this.logs.similar(
      user,
      projectId,
      query.q,
      this.gate.forRequest(req),
    );
  }
}
