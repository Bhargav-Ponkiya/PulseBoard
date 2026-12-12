import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import Redis from 'ioredis';
import { Not, Repository } from 'typeorm';
import { AuthUser, CryptoService, REDIS_CLIENT, sha256 } from '@app/common';
import { Incident, IncidentStatus, Monitor, Project } from '@app/database';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import { ProjectAccessService } from './project-access.service';

export const MAX_PROJECTS_PER_USER = 10;

export interface ProjectView {
  id: string;
  name: string;
  slug: string;
  githubRepo: string | null;
  apiKeyPrefix: string | null;
  apiKeyCreatedAt: string | null;
  webhookConfigured: boolean;
  lastPushAt: string | null;
  alertErrorThreshold: number;
  alertWindowSeconds: number;
  isDemo: boolean;
  createdAt: string;
  openIncidents: number;
  monitors: number;
}

export interface RevealedSecret {
  value: string;
  shownOnce: true;
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    private readonly access: ProjectAccessService,
    private readonly crypto: CryptoService,
    private readonly config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Lists the user's projects with headline counts. */
  async list(user: AuthUser): Promise<ProjectView[]> {
    const projects = await this.projects.find({
      where: { userId: user.id },
      order: { createdAt: 'ASC' },
      select: {
        id: true,
        name: true,
        slug: true,
        githubRepo: true,
        apiKeyPrefix: true,
        apiKeyCreatedAt: true,
        githubWebhookSecret: true,
        lastPushAt: true,
        alertErrorThreshold: true,
        alertWindowSeconds: true,
        isDemo: true,
        createdAt: true,
      },
    });
    return Promise.all(projects.map((p) => this.toView(p)));
  }

  /** Returns one project. */
  async get(user: AuthUser, projectId: string): Promise<ProjectView> {
    await this.access.require(user, projectId);
    const project = await this.projects.findOneOrFail({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        slug: true,
        githubRepo: true,
        apiKeyPrefix: true,
        apiKeyCreatedAt: true,
        githubWebhookSecret: true,
        lastPushAt: true,
        alertErrorThreshold: true,
        alertWindowSeconds: true,
        isDemo: true,
        createdAt: true,
      },
    });
    return this.toView(project);
  }

  /** Creates a project and returns its ingest API key (shown once, only its hash is stored). */
  async create(
    user: AuthUser,
    dto: CreateProjectDto,
  ): Promise<{ project: ProjectView; apiKey: RevealedSecret }> {
    const count = await this.projects.count({ where: { userId: user.id } });
    if (count >= MAX_PROJECTS_PER_USER) {
      throw new BadRequestException(
        `You can have up to ${MAX_PROJECTS_PER_USER} projects.`,
      );
    }
    const apiKey = this.newApiKey();
    const project = await this.projects.save(
      this.projects.create({
        userId: user.id,
        name: dto.name,
        slug: `${slugify(dto.name)}-${randomBytes(3).toString('hex')}`,
        githubRepo: dto.githubRepo || null,
        apiKeyHash: sha256(apiKey),
        apiKeyPrefix: apiKey.slice(0, 12),
        apiKeyCreatedAt: new Date(),
        isDemo: false,
      }),
    );
    return {
      project: await this.get(user, project.id),
      apiKey: { value: apiKey, shownOnce: true },
    };
  }

  /** Updates name, repository and alert thresholds. */
  async update(
    user: AuthUser,
    projectId: string,
    dto: UpdateProjectDto,
  ): Promise<ProjectView> {
    await this.access.require(user, projectId);
    await this.projects.update(
      { id: projectId },
      {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.githubRepo !== undefined
          ? { githubRepo: dto.githubRepo || null }
          : {}),
        ...(dto.alertErrorThreshold !== undefined
          ? { alertErrorThreshold: dto.alertErrorThreshold }
          : {}),
        ...(dto.alertWindowSeconds !== undefined
          ? { alertWindowSeconds: dto.alertWindowSeconds }
          : {}),
      },
    );
    return this.get(user, projectId);
  }

  /** Deletes a project and everything attached to it in Postgres (logs expire on their own). */
  async remove(user: AuthUser, projectId: string): Promise<void> {
    const project = await this.access.require(user, projectId);
    const withHash = await this.projects.findOne({
      where: { id: project.id },
      select: { id: true, apiKeyHash: true },
    });
    await this.projects.delete({ id: project.id });
    if (withHash?.apiKeyHash)
      await this.redis.del(`apikey:valid:${withHash.apiKeyHash}`);
  }

  /** Replaces the ingest API key; the old key stops working immediately. */
  async rotateApiKey(
    user: AuthUser,
    projectId: string,
  ): Promise<RevealedSecret> {
    await this.access.require(user, projectId);
    const old = await this.projects.findOne({
      where: { id: projectId },
      select: { id: true, apiKeyHash: true },
    });
    const apiKey = this.newApiKey();
    await this.projects.update(
      { id: projectId },
      {
        apiKeyHash: sha256(apiKey),
        apiKeyPrefix: apiKey.slice(0, 12),
        apiKeyCreatedAt: new Date(),
      },
    );
    if (old?.apiKeyHash) await this.redis.del(`apikey:valid:${old.apiKeyHash}`);
    return { value: apiKey, shownOnce: true };
  }

  /** Creates (or replaces) the GitHub webhook secret and returns it once with the payload URL. */
  async createWebhookSecret(
    user: AuthUser,
    projectId: string,
  ): Promise<{ url: string; secret: RevealedSecret }> {
    await this.access.require(user, projectId);
    const secret = randomBytes(24).toString('base64url');
    await this.projects.update(
      { id: projectId },
      { githubWebhookSecret: this.crypto.encrypt(secret) },
    );
    const base = this.config.get<string>('PUBLIC_API_URL') ?? '';
    return {
      url: `${base}/webhooks/github/${projectId}`,
      secret: { value: secret, shownOnce: true },
    };
  }

  private newApiKey(): string {
    return `pb_live_${randomBytes(24).toString('base64url')}`;
  }

  private async toView(project: Project): Promise<ProjectView> {
    const [openIncidents, monitors] = await Promise.all([
      this.incidents.count({
        where: { projectId: project.id, status: Not(IncidentStatus.RESOLVED) },
      }),
      this.monitors.count({ where: { projectId: project.id } }),
    ]);
    return {
      id: project.id,
      name: project.name,
      slug: project.slug,
      githubRepo: project.githubRepo,
      apiKeyPrefix: project.apiKeyPrefix,
      apiKeyCreatedAt: project.apiKeyCreatedAt?.toISOString() ?? null,
      webhookConfigured: Boolean(project.githubWebhookSecret),
      lastPushAt: project.lastPushAt?.toISOString() ?? null,
      alertErrorThreshold: project.alertErrorThreshold,
      alertWindowSeconds: project.alertWindowSeconds,
      isDemo: project.isDemo,
      createdAt: project.createdAt.toISOString(),
      openIncidents,
      monitors,
    };
  }
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'project'
  );
}
