import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Transform, Type } from 'class-transformer';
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
import { Repository } from 'typeorm';
import {
  AuthUser,
  CurrentUser,
  DemoAllowed,
  LivePublisher,
  RateLimit,
  RegionGate,
  RegionVerdict,
  VisitorRequest,
} from '@app/common';
import {
  Incident,
  IncidentEvent,
  IncidentStatus,
  RcaStatus,
  likelyCause,
} from '@app/database';
import { EventPublisher } from '@app/rabbitmq';
import { ProjectAccessService } from '../projects/project-access.service';

export class ListIncidentsQuery {
  @IsOptional()
  @IsIn(['active', 'open', 'acknowledged', 'resolved', 'all'])
  status?: 'active' | 'open' | 'acknowledged' | 'resolved' | 'all';

  @IsOptional()
  @Matches(/^[\w.-]{1,100}$/)
  service?: string;

  /** Return incidents that started before this time (cursor pagination). */
  @IsOptional()
  @IsISO8601()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class NoteDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 500)
  message: string;
}

export type IncidentSummary = Pick<
  Incident,
  | 'id'
  | 'title'
  | 'service'
  | 'status'
  | 'severity'
  | 'source'
  | 'startedAt'
  | 'acknowledgedAt'
  | 'resolvedAt'
  | 'suppressedCount'
  | 'errorCount'
  | 'rcaStatus'
> & {
  rcaSummary: string | null;
  rcaConfidence: string | null;
  topSuspect: { sha: string; author: string; score: number } | null;
};

export interface IncidentDetail extends Incident {
  timeline: IncidentEvent[];
}

@Injectable()
export class IncidentsService {
  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(IncidentEvent)
    private readonly events: Repository<IncidentEvent>,
    private readonly access: ProjectAccessService,
    private readonly publisher: EventPublisher,
    private readonly live: LivePublisher,
    private readonly gate: RegionGate,
  ) {}

  /** Lists incidents, newest first, with a cursor on startedAt. */
  async list(
    user: AuthUser,
    projectId: string,
    query: ListIncidentsQuery,
  ): Promise<{ items: IncidentSummary[]; nextCursor: string | null }> {
    await this.access.require(user, projectId);
    const limit = query.limit ?? 25;
    const qb = this.incidents
      .createQueryBuilder('i')
      .where('i."projectId" = :projectId', { projectId })
      .orderBy('i."startedAt"', 'DESC')
      .take(limit + 1);
    const status = query.status ?? 'all';
    if (status === 'active')
      qb.andWhere('i.status <> :resolved', {
        resolved: IncidentStatus.RESOLVED,
      });
    else if (status !== 'all') qb.andWhere('i.status = :status', { status });
    if (query.service)
      qb.andWhere('i.service = :service', { service: query.service });
    if (query.before)
      qb.andWhere('i."startedAt" < :before', {
        before: new Date(query.before),
      });
    const rows = await qb.getMany();
    const items = rows.slice(0, limit).map(toSummary);
    return {
      items,
      nextCursor:
        rows.length > limit ? rows[limit - 1].startedAt.toISOString() : null,
    };
  }

  /** Full incident with evidence, commits, similar incidents, RCA and timeline. */
  async get(
    user: AuthUser,
    projectId: string,
    incidentId: string,
  ): Promise<IncidentDetail> {
    const incident = await this.require(user, projectId, incidentId);
    const timeline = await this.events.find({
      where: { incidentId },
      order: { createdAt: 'ASC' },
    });
    return { ...incident, timeline };
  }

  /** Marks an incident acknowledged (someone is on it). */
  async acknowledge(
    user: AuthUser,
    projectId: string,
    incidentId: string,
  ): Promise<IncidentDetail> {
    const incident = await this.require(user, projectId, incidentId);
    if (incident.status !== IncidentStatus.OPEN) {
      throw new BadRequestException(`Incident is already ${incident.status}`);
    }
    await this.incidents.update(
      { id: incident.id },
      { status: IncidentStatus.ACKNOWLEDGED, acknowledgedAt: new Date() },
    );
    await this.events.save(
      this.events.create({
        incidentId,
        type: 'acknowledged',
        message: `Acknowledged by ${user.name}`,
        actor: user.name,
        data: {},
      }),
    );
    await this.live.publish(projectId, {
      type: 'INCIDENT_UPDATED',
      incidentId,
      stage: 'acknowledged',
    });
    return this.get(user, projectId, incidentId);
  }

  /** Requests resolution; the alert service resolves it and releases the alert gate. */
  async resolve(
    user: AuthUser,
    projectId: string,
    incidentId: string,
  ): Promise<{ accepted: true }> {
    const incident = await this.require(user, projectId, incidentId);
    if (incident.status === IncidentStatus.RESOLVED)
      throw new BadRequestException('Incident is already resolved');
    await this.publisher.publish('incident.resolved', {
      projectId,
      service: incident.service,
      monitorId: incident.monitorId,
      incidentId,
      actor: user.name,
      reason: 'user',
      resolvedAt: new Date(),
    });
    return { accepted: true };
  }

  /** Regenerates the AI report (after a failure, or on request). */
  async retryRca(
    user: AuthUser,
    projectId: string,
    incidentId: string,
    region: RegionVerdict,
  ): Promise<{ accepted: true }> {
    const incident = await this.require(user, projectId, incidentId);
    this.gate.require(region);
    await this.incidents.update(
      { id: incident.id },
      { rcaStatus: RcaStatus.PENDING, rcaError: null },
    );
    await this.events.save(
      this.events.create({
        incidentId,
        type: 'rca_retry_requested',
        message: `AI report requested by ${user.name}`,
        actor: user.name,
        data: {},
      }),
    );
    await this.publisher.publish('incident.rca_requested', {
      projectId,
      incidentId,
      requestedBy: user.name,
      force: true,
      country: region.country,
    });
    return { accepted: true };
  }

  /** Adds a note to the timeline. */
  async addNote(
    user: AuthUser,
    projectId: string,
    incidentId: string,
    dto: NoteDto,
  ): Promise<IncidentEvent> {
    await this.require(user, projectId, incidentId);
    return this.events.save(
      this.events.create({
        incidentId,
        type: 'note',
        message: dto.message,
        actor: user.name,
        data: {},
      }),
    );
  }

  private async require(
    user: AuthUser,
    projectId: string,
    incidentId: string,
  ): Promise<Incident> {
    await this.access.require(user, projectId);
    const incident = await this.incidents.findOne({
      where: { id: incidentId, projectId },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    return incident;
  }
}

/** Compact list representation. */
export function toSummary(i: Incident): IncidentSummary {
  const top = likelyCause(i.suspectCommits);
  return {
    id: i.id,
    title: i.title,
    service: i.service,
    status: i.status,
    severity: i.severity,
    source: i.source,
    startedAt: i.startedAt,
    acknowledgedAt: i.acknowledgedAt,
    resolvedAt: i.resolvedAt,
    suppressedCount: i.suppressedCount,
    errorCount: i.errorCount,
    rcaStatus: i.rcaStatus,
    rcaSummary: i.rca?.summary ?? null,
    rcaConfidence: i.rca?.confidence ?? null,
    topSuspect: top
      ? { sha: top.sha, author: top.author, score: top.score }
      : null,
  };
}

@Controller('projects/:projectId/incidents')
export class IncidentsController {
  constructor(
    private readonly incidents: IncidentsService,
    private readonly gate: RegionGate,
  ) {}

  /** Lists incidents. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() query: ListIncidentsQuery,
  ): Promise<{ items: IncidentSummary[]; nextCursor: string | null }> {
    return this.incidents.list(user, projectId, query);
  }

  /** One incident with its timeline. */
  @Get(':incidentId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
  ): Promise<IncidentDetail> {
    return this.incidents.get(user, projectId, incidentId);
  }

  /** Acknowledges an incident. */
  @Post(':incidentId/acknowledge')
  @HttpCode(HttpStatus.OK)
  acknowledge(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
  ): Promise<IncidentDetail> {
    return this.incidents.acknowledge(user, projectId, incidentId);
  }

  /** Resolves an incident. */
  @Post(':incidentId/resolve')
  @HttpCode(HttpStatus.ACCEPTED)
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
  ): Promise<{ accepted: true }> {
    return this.incidents.resolve(user, projectId, incidentId);
  }

  /** Regenerates the AI report. Allowed in the demo (it is capped per day). */
  @DemoAllowed()
  @RateLimit({ name: 'incidents:rca', limit: 6, windowSeconds: 600 })
  @Post(':incidentId/rca')
  @HttpCode(HttpStatus.ACCEPTED)
  retryRca(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
    @Req() req: VisitorRequest,
  ): Promise<{ accepted: true }> {
    return this.incidents.retryRca(
      user,
      projectId,
      incidentId,
      this.gate.forRequest(req),
    );
  }

  /** Adds a timeline note. */
  @Post(':incidentId/notes')
  addNote(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
    @Body() dto: NoteDto,
  ): Promise<IncidentEvent> {
    return this.incidents.addNote(user, projectId, incidentId, dto);
  }
}
