import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import Redis from 'ioredis';
import { Model } from 'mongoose';
import { In, Not, Repository } from 'typeorm';
import { AiRegionService, AiService, savedEmbedding } from '@app/ai';
import {
  AlertGate,
  AuthUser,
  LivePublisher,
  RateLimiter,
  REDIS_CLIENT,
  errorMessage,
} from '@app/common';
import { fingerprintMessage, normalizeMessage } from '@app/contracts';
import {
  Commit,
  ErrorSignature,
  Incident,
  IncidentEvent,
  IncidentSeverity,
  IncidentStatus,
  Log,
  Metric,
  Monitor,
  MonitorStatus,
  Project,
  RcaStatus,
  User,
} from '@app/database';
import { EventPublisher } from '@app/rabbitmq';
import { AuthService } from '../auth/auth.service';
import { AuthResult } from '../auth/token.types';
import {
  BACKGROUND_LINES,
  demoEmbeddingTexts,
  DEMO_PROJECT,
  DEMO_SERVICES,
  DEMO_USER,
  PAST_INCIDENT,
  SEED_COMMITS,
  SIMULATED_COMMIT,
  SIMULATED_ERROR,
  SIMULATED_SERVICE,
} from './demo-scenario';

export const SIMULATED_ERROR_COUNT = 17;
const RESET_INTERVAL_MS = 24 * 3600_000;
const LOCK_KEY = 'demo:simulation:lock';
const LAST_RESET_KEY = 'demo:last-reset';

export interface DemoSession extends AuthResult {
  projectId: string;
}

export interface SimulationTicket {
  simulationId: string;
  service: string;
  errorsToSend: number;
  threshold: number;
  expectedSuppressed: number;
}

export interface DemoStatus {
  enabled: boolean;
  projectId: string | null;
  lastResetAt: string | null;
  nextResetAt: string | null;
  simulationRunning: boolean;
  aiAvailable: boolean;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The public demo: a seeded, read-only workspace and a "Simulate an incident"
 * action that pushes a bad commit and streams real error logs through the full
 * pipeline (RabbitMQ → ingestor → alert gate → alert service → AI), so a
 * visitor watches an actual incident, not an animation.
 */
@Injectable()
export class DemoService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoService.name);
  private projectId: string | null = null;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(IncidentEvent)
    private readonly events: Repository<IncidentEvent>,
    @InjectRepository(Commit) private readonly commits: Repository<Commit>,
    @InjectModel(Log.name) private readonly logs: Model<Log>,
    @InjectModel(Metric.name) private readonly metrics: Model<Metric>,
    @InjectModel(ErrorSignature.name)
    private readonly signatures: Model<ErrorSignature>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly ai: AiService,
    private readonly regions: AiRegionService,
    private readonly gate: AlertGate,
    private readonly publisher: EventPublisher,
    private readonly live: LivePublisher,
    private readonly limiter: RateLimiter,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  /** Seeds the demo on first boot and resets it if the last reset is older than a day. */
  onApplicationBootstrap(): void {
    if (!this.enabled) return;
    void this.ensureFresh();
  }

  private get enabled(): boolean {
    return this.config.get<boolean>('DEMO_ENABLED') === true;
  }

  private assertEnabled(): void {
    if (!this.enabled) {
      throw new ServiceUnavailableException({
        message: 'The live demo is paused right now.',
        code: 'DEMO_PAUSED',
      });
    }
  }

  /** Public status of the demo, used by the landing page. */
  async status(): Promise<DemoStatus> {
    const [last, lock] = await Promise.all([
      this.redis.get(LAST_RESET_KEY),
      this.redis.exists(LOCK_KEY),
    ]);
    return {
      enabled: this.enabled,
      projectId: this.enabled
        ? await this.demoProjectId().catch(() => null)
        : null,
      lastResetAt: last,
      nextResetAt: last
        ? new Date(new Date(last).getTime() + RESET_INTERVAL_MS).toISOString()
        : null,
      simulationRunning: lock === 1,
      aiAvailable: this.ai.rcaAvailable,
    };
  }

  /** Issues a 2-hour read-only session for the demo workspace. */
  async session(ip: string): Promise<DemoSession> {
    this.assertEnabled();
    await this.limiter.consume(
      `demo:session:${ip}`,
      30,
      3600,
      'Too many demo sessions from this network. Try again later.',
    );
    const { user, projectId } = await this.workspace();
    return { ...(await this.auth.demoSession(user)), projectId };
  }

  /** The shared demo account and its project, or a 503 while the demo is paused. */
  async workspace(): Promise<{ user: User; projectId: string }> {
    this.assertEnabled();
    const projectId = await this.demoProjectId();
    const user = await this.users.findOneOrFail({
      where: { email: DEMO_USER.email },
    });
    return { user, projectId };
  }

  /** Starts a simulated incident in the demo workspace (one at a time, rate-limited). */
  async simulate(
    user: AuthUser,
    ip: string,
    country: string | null,
  ): Promise<SimulationTicket> {
    this.assertEnabled();
    if (!user.isDemo)
      throw new ForbiddenException(
        'Simulation is available in the demo workspace.',
      );
    const projectId = await this.demoProjectId();
    const perIp =
      this.config.get<number>('DEMO_SIMULATIONS_PER_IP_PER_HOUR') ?? 4;
    const global = this.config.get<number>('DEMO_SIMULATIONS_PER_HOUR') ?? 30;

    const locked = await this.redis.set(LOCK_KEY, '1', 'EX', 45, 'NX');
    if (locked !== 'OK') {
      throw new ConflictException(
        'A simulation is already running. Watch it on the dashboard; it finishes in under a minute.',
      );
    }
    const simulationId = randomUUID();
    try {
      await this.limiter.consume(
        `demo:simulate:${ip}`,
        perIp,
        3600,
        `You can run ${perIp} simulations per hour. The last ones are still on the dashboard.`,
      );
      await this.limiter.consume(
        'demo:simulate:all',
        global,
        3600,
        'The demo has reached its hourly simulation limit. Please try again later.',
      );
      await this.closeActiveIncidents(projectId);
      await this.clearPreviousRun(projectId);
      await this.regions.rememberRun(simulationId, country);
    } catch (error) {
      await this.redis.del(LOCK_KEY);
      throw error;
    }

    const project = await this.projects.findOneOrFail({
      where: { id: projectId },
    });
    void this.run(projectId, simulationId);
    return {
      simulationId,
      service: SIMULATED_SERVICE,
      errorsToSend: SIMULATED_ERROR_COUNT,
      threshold: project.alertErrorThreshold,
      expectedSuppressed: Math.max(
        0,
        SIMULATED_ERROR_COUNT - project.alertErrorThreshold,
      ),
    };
  }

  /** Wipes and reseeds the demo workspace. Only ever touches the project flagged isDemo. */
  async reset(actor: string): Promise<{ reset: true; at: string }> {
    const project = await this.projects.findOne({
      where: { slug: DEMO_PROJECT.slug, isDemo: true },
    });
    if (project) {
      const incidents = await this.incidents.find({
        where: { projectId: project.id },
        select: { id: true },
      });
      for (const incident of incidents) {
        await this.publisher.publish('incident.resolved', {
          projectId: project.id,
          service: SIMULATED_SERVICE,
          monitorId: null,
          incidentId: incident.id,
          actor,
          reason: 'demo_reset',
          resolvedAt: new Date(),
        });
      }
      await sleep(incidents.length > 0 ? 1500 : 0);
      await this.incidents.delete({ projectId: project.id });
      await this.commits.delete({ projectId: project.id });
      await this.monitors.delete({ projectId: project.id });
      await Promise.all([
        this.logs.deleteMany({ projectId: project.id }),
        this.metrics.deleteMany({ projectId: project.id }),
        this.signatures.deleteMany({ projectId: project.id }),
      ]);
      for (const service of DEMO_SERVICES)
        await this.gate.release(project.id, service);
    }
    await this.seed();
    const at = new Date().toISOString();
    await this.redis.set(LAST_RESET_KEY, at);
    this.logger.log(`Demo workspace reset by ${actor}`);
    return { reset: true, at };
  }

  private async ensureFresh(): Promise<void> {
    try {
      const last = await this.redis.get(LAST_RESET_KEY);
      const exists = await this.projects.exists({
        where: { slug: DEMO_PROJECT.slug, isDemo: true },
      });
      if (
        !exists ||
        !last ||
        Date.now() - new Date(last).getTime() > RESET_INTERVAL_MS
      ) {
        await this.reset('scheduler');
      }
    } catch (error) {
      this.logger.error(`Demo seed failed: ${errorMessage(error)}`);
    }
  }

  private async demoProjectId(): Promise<string> {
    if (this.projectId) return this.projectId;
    let project = await this.projects.findOne({
      where: { slug: DEMO_PROJECT.slug, isDemo: true },
    });
    if (!project) {
      await this.reset('first-visit');
      project = await this.projects.findOneOrFail({
        where: { slug: DEMO_PROJECT.slug, isDemo: true },
      });
    }
    this.projectId = project.id;
    return project.id;
  }

  /** Resolves leftover incidents so the next simulation opens a fresh one. */
  private async closeActiveIncidents(projectId: string): Promise<void> {
    const active = await this.incidents.find({
      where: { projectId, status: Not(IncidentStatus.RESOLVED) },
      select: { id: true, service: true, monitorId: true },
    });
    if (active.length === 0) return;
    for (const incident of active) {
      await this.publisher.publish('incident.resolved', {
        projectId,
        service: incident.service,
        monitorId: incident.monitorId,
        incidentId: incident.id,
        actor: 'demo',
        reason: 'demo_reset',
        resolvedAt: new Date(),
      });
    }
    for (let i = 0; i < 24; i += 1) {
      await sleep(250);
      const remaining = await this.incidents.count({
        where: {
          id: In(active.map((a) => a.id)),
          status: Not(IncidentStatus.RESOLVED),
        },
      });
      if (remaining === 0) return;
    }
    throw new ConflictException(
      'The previous demo incident is still closing. Try again in a few seconds.',
    );
  }

  /**
   * Each run starts from a clean slate: the previous run's simulated commit,
   * its error logs and the error-rate counters are removed, so counts and suspects describe this
   * run only.
   */
  private async clearPreviousRun(projectId: string): Promise<void> {
    await this.commits.delete({ projectId, source: 'simulation' });
    await this.logs.deleteMany({
      projectId,
      service: SIMULATED_SERVICE,
      level: 'error',
    });
    for (const pattern of [
      `errrate:${projectId}:*`,
      `errors:last:${projectId}:*`,
    ]) {
      let cursor = '0';
      do {
        const [next, keys] = await this.redis.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          200,
        );
        cursor = next;
        if (keys.length > 0) await this.redis.del(...keys);
      } while (cursor !== '0');
    }
  }

  /** The simulation itself: a bad commit, then real error logs through the pipeline. */
  private async run(projectId: string, simulationId: string): Promise<void> {
    const opts = { correlationId: simulationId };
    try {
      await this.live.publish(projectId, {
        type: 'SIMULATION',
        simulationId,
        stage: 'started',
        service: SIMULATED_SERVICE,
      });
      const sha = randomBytes(20).toString('hex');
      await this.commits.insert({
        projectId,
        sha,
        message: SIMULATED_COMMIT.message,
        author: SIMULATED_COMMIT.author,
        authorAvatarUrl: null,
        url: null,
        branch: 'main',
        committedAt: new Date(Date.now() - 3 * 60_000),
        files: SIMULATED_COMMIT.files,
        additions: SIMULATED_COMMIT.files.reduce((s, f) => s + f.additions, 0),
        deletions: SIMULATED_COMMIT.files.reduce((s, f) => s + f.deletions, 0),
        source: 'simulation',
      });
      await this.live.publish(projectId, {
        type: 'SIMULATION',
        simulationId,
        stage: 'commit_pushed',
        service: SIMULATED_SERVICE,
      });

      await this.seedSimulatedSignature(projectId);
      await sleep(600);
      await this.publisher.publish(
        'log.received',
        {
          projectId,
          logs: BACKGROUND_LINES.slice(0, 4).map((line) => ({
            ...line,
            timestamp: new Date(),
          })),
        },
        opts,
      );
      await this.live.publish(projectId, {
        type: 'SIMULATION',
        simulationId,
        stage: 'errors_streaming',
        service: SIMULATED_SERVICE,
      });

      for (let i = 0; i < SIMULATED_ERROR_COUNT; i += 1) {
        await sleep(450);
        const logs = [
          {
            service: SIMULATED_SERVICE,
            level: 'error' as const,
            message: SIMULATED_ERROR.split('\n')[0],
            metadata: {
              stack: SIMULATED_ERROR,
              route: 'POST /api/cart/checkout',
              orderDraft: `draft_${1000 + i}`,
            },
            timestamp: new Date(),
          },
          ...(i % 3 === 0
            ? [
                {
                  ...BACKGROUND_LINES[(i / 3 + 4) % BACKGROUND_LINES.length],
                  timestamp: new Date(),
                },
              ]
            : []),
        ];
        await this.publisher.publish('log.received', { projectId, logs }, opts);
      }
      await this.live.publish(projectId, {
        type: 'SIMULATION',
        simulationId,
        stage: 'finished',
        service: SIMULATED_SERVICE,
      });
    } catch (error) {
      this.logger.error(
        `Simulation ${simulationId} failed: ${errorMessage(error)}`,
      );
    } finally {
      await this.redis.del(LOCK_KEY);
    }
  }

  /** Gives the simulated error its saved vector, so similar incidents are found without a model call. */
  private async seedSimulatedSignature(projectId: string): Promise<void> {
    const message = SIMULATED_ERROR.split('\n')[0];
    const normalizedMessage = normalizeMessage(message);
    const embedding = savedEmbedding(
      demoEmbeddingTexts()[1],
      this.ai.embeddingModel,
    );
    if (!embedding) return;
    const now = new Date();
    await this.signatures.updateOne(
      {
        projectId,
        fingerprint: fingerprintMessage(SIMULATED_SERVICE, message),
      },
      {
        $setOnInsert: {
          service: SIMULATED_SERVICE,
          normalizedMessage,
          sampleMessage: message,
          occurrences: 0,
          firstSeen: now,
          lastSeen: now,
          incidents: [],
        },
        $set: { embedding, embeddingModel: this.ai.embeddingModel },
      },
      { upsert: true },
    );
  }

  /** Creates the demo user, project, monitor, commit history, background logs and one past incident. */
  private async seed(): Promise<void> {
    let user = await this.users.findOne({ where: { email: DEMO_USER.email } });
    if (!user) {
      user = await this.users.save(
        this.users.create({
          ...DEMO_USER,
          passwordHash: null,
          isDemo: true,
          isActive: true,
        }),
      );
    }
    let project = await this.projects.findOne({
      where: { slug: DEMO_PROJECT.slug },
    });
    if (!project) {
      project = await this.projects.save(
        this.projects.create({
          userId: user.id,
          name: DEMO_PROJECT.name,
          slug: DEMO_PROJECT.slug,
          githubRepo: DEMO_PROJECT.repo,
          apiKeyHash: null,
          apiKeyPrefix: null,
          isDemo: true,
          alertErrorThreshold: 5,
          alertWindowSeconds: 60,
        }),
      );
    }
    if (!project.isDemo)
      throw new Error(
        'Refusing to seed: the demo slug belongs to a non-demo project',
      );
    this.projectId = project.id;
    const projectId = project.id;
    const now = Date.now();

    await this.monitors.save(
      this.monitors.create({
        projectId,
        name: 'Example external check (githubstatus.com)',
        service: 'external-check',
        url: 'https://www.githubstatus.com/api/v2/status.json',
        intervalSeconds: 600,
        expectedStatus: 200,
        timeoutMs: 10000,
        isActive: true,
        currentStatus: MonitorStatus.PENDING,
      }),
    );

    const seedCommits = SEED_COMMITS.map((c) => ({
      projectId,
      sha: c.sha,
      message: c.message,
      author: c.author,
      authorAvatarUrl: null,
      url: null,
      branch: 'main',
      committedAt: new Date(now - c.hoursAgo * 3600_000),
      files: c.files,
      additions: c.files.reduce((s, f) => s + f.additions, 0),
      deletions: c.files.reduce((s, f) => s + f.deletions, 0),
      source: 'seed' as const,
    }));
    const pastStart = new Date(now - PAST_INCIDENT.daysAgo * 86400_000);
    const pastCommitAt = new Date(pastStart.getTime() - 6 * 60_000);
    await this.commits
      .createQueryBuilder()
      .insert()
      .values([
        ...seedCommits,
        {
          projectId,
          sha: PAST_INCIDENT.commit.sha,
          message: PAST_INCIDENT.commit.message,
          author: PAST_INCIDENT.commit.author,
          authorAvatarUrl: null,
          url: null,
          branch: 'main',
          committedAt: pastCommitAt,
          files: [
            {
              filename: PAST_INCIDENT.commit.file,
              status: 'modified',
              additions: 1,
              deletions: 1,
              patch: PAST_INCIDENT.commit.patch,
            },
          ],
          additions: 1,
          deletions: 1,
          source: 'seed' as const,
        },
      ])
      .orIgnore()
      .execute();

    // Two hours of ordinary traffic so the dashboard is not empty.
    const background = Array.from({ length: 96 }, (_v, i) => {
      const line = BACKGROUND_LINES[i % BACKGROUND_LINES.length];
      return {
        ingestId: `seed:${randomUUID()}`,
        projectId,
        service: line.service,
        level: line.level,
        message: line.message,
        fingerprint: fingerprintMessage(line.service, line.message),
        metadata: { seeded: true },
        traceId: null,
        correlationId: null,
        timestamp: new Date(now - (96 - i) * 75_000),
      };
    });
    await this.logs.insertMany(background, { ordered: false });

    // The past incident, resolved, with its report: what the simulation will be matched against.
    const pastFingerprint = fingerprintMessage(
      SIMULATED_SERVICE,
      PAST_INCIDENT.error.split('\n')[0],
    );
    const pastResolved = new Date(
      pastStart.getTime() + PAST_INCIDENT.durationMinutes * 60_000,
    );
    const past = await this.incidents.save(
      this.incidents.create({
        projectId,
        monitorId: null,
        service: SIMULATED_SERVICE,
        title: PAST_INCIDENT.title,
        status: IncidentStatus.RESOLVED,
        severity: IncidentSeverity.MAJOR,
        source: 'error_rate',
        triggerEventId: randomUUID(),
        correlationId: null,
        startedAt: pastStart,
        acknowledgedAt: new Date(pastStart.getTime() + 4 * 60_000),
        resolvedAt: pastResolved,
        resolvedReason: 'user',
        suppressedCount: 9,
        errorCount: 14,
        topFingerprint: pastFingerprint,
        evidence: [
          {
            ref: 'E1',
            fingerprint: pastFingerprint,
            service: SIMULATED_SERVICE,
            level: 'error',
            message: PAST_INCIDENT.error.split('\n')[0],
            count: 14,
            firstSeen: pastStart.toISOString(),
            lastSeen: new Date(pastStart.getTime() + 3 * 60_000).toISOString(),
            sampleLogId: 'seed',
            stack: PAST_INCIDENT.error,
            filePaths: ['src/cart/coupons.ts', 'src/cart/cart.service.ts'],
          },
        ],
        suspectCommits: [
          {
            ref: 'C1',
            sha: PAST_INCIDENT.commit.sha,
            message: PAST_INCIDENT.commit.message,
            author: PAST_INCIDENT.commit.author,
            authorAvatarUrl: null,
            url: null,
            committedAt: pastCommitAt.toISOString(),
            minutesBeforeIncident: 6,
            score: 0.89,
            likely: true,
            reasons: [
              'committed 6 min before the incident',
              'changed src/cart/coupons.ts, which appears in the error stack',
            ],
            files: [
              {
                filename: PAST_INCIDENT.commit.file,
                additions: 1,
                deletions: 1,
                status: 'modified',
              },
            ],
            diffExcerpt: `--- ${PAST_INCIDENT.commit.file}\n${PAST_INCIDENT.commit.patch}`,
          },
        ],
        similarIncidents: [],
        rcaStatus: RcaStatus.READY,
        rca: {
          ...PAST_INCIDENT.rca,
          citedEvidence: [
            { ref: 'E1', why: 'Every error is thrown in applyCoupon' },
            {
              ref: 'C1',
              why: 'Changed the line in the stack trace 6 minutes earlier',
            },
          ],
          suspectCommitSha: PAST_INCIDENT.commit.sha,
          severity: 'major',
        },
        rcaModel: 'example report (seeded)',
        rcaGeneratedAt: new Date(pastStart.getTime() + 40_000),
        notifiedAt: null,
      }),
    );
    await this.events.save(
      [
        {
          type: 'opened' as const,
          at: 0,
          message: 'Opened: 5 errors in 60s (threshold 5)',
          actor: 'ingestor-service',
        },
        {
          type: 'commits_correlated' as const,
          at: 8,
          message: 'Likely cause: 7e6d5c4 by sam.okafor (score 0.89)',
          actor: 'alert-service',
        },
        {
          type: 'rca_ready' as const,
          at: 40,
          message: 'Root-cause report ready (high confidence)',
          actor: 'alert-service',
        },
        {
          type: 'acknowledged' as const,
          at: 240,
          message: 'Acknowledged by Sam Okafor',
          actor: 'Sam Okafor',
        },
        {
          type: 'note' as const,
          at: 600,
          message: 'Reverted 7e6d5c4; error rate back to zero.',
          actor: 'Sam Okafor',
        },
        {
          type: 'resolved' as const,
          at: PAST_INCIDENT.durationMinutes * 60,
          message: `Resolved after ${PAST_INCIDENT.durationMinutes} min: resolved by Sam Okafor`,
          actor: 'Sam Okafor',
        },
      ].map((e) =>
        this.events.create({
          incidentId: past.id,
          type: e.type,
          message: e.message,
          actor: e.actor,
          data: { seeded: true },
          createdAt: new Date(pastStart.getTime() + e.at * 1000),
        }),
      ),
    );

    const normalized = normalizeMessage(PAST_INCIDENT.error.split('\n')[0]);
    const embedding = savedEmbedding(
      demoEmbeddingTexts()[0],
      this.ai.embeddingModel,
    );
    await this.signatures.updateOne(
      { projectId, fingerprint: pastFingerprint },
      {
        $set: {
          projectId,
          fingerprint: pastFingerprint,
          service: SIMULATED_SERVICE,
          normalizedMessage: normalized,
          sampleMessage: PAST_INCIDENT.error.split('\n')[0],
          occurrences: 14,
          firstSeen: pastStart,
          lastSeen: new Date(pastStart.getTime() + 3 * 60_000),
          embedding: embedding ?? undefined,
          embeddingModel: embedding ? this.ai.embeddingModel : null,
          incidents: [
            {
              incidentId: past.id,
              title: past.title,
              occurredAt: pastStart,
              resolvedAt: pastResolved,
              resolution: `${PAST_INCIDENT.rca.probableCause} Fix: ${PAST_INCIDENT.rca.immediateFix}`,
            },
          ],
        },
      },
      { upsert: true },
    );
    if (!embedding)
      this.logger.warn(
        `No saved demo embedding for ${this.ai.embeddingModel}: similar-incident matching will be empty`,
      );
  }
}
