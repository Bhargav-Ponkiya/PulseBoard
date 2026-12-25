import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import {
  errorMessage,
  parseCountry,
  REDIS_CLIENT,
  RegionGate,
  RegionVerdict,
} from '@app/common';
import { Project } from '@app/database';

const RUN_TTL_SECONDS = 24 * 3600;
const runKey = (correlationId: string): string =>
  `demo:run-country:${correlationId}`;

/**
 * Finds out on whose behalf background work runs, for jobs that have no
 * request: the project's owner, or in the shared demo the visitor who started
 * the simulation. Anything it cannot establish counts as an unknown country,
 * which keeps AI off.
 */
@Injectable()
export class AiRegionService {
  private readonly logger = new Logger(AiRegionService.name);

  constructor(
    private readonly gate: RegionGate,
    private readonly db: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Remembers who started a demo simulation; every event of the run carries its id as correlation id. */
  async rememberRun(
    simulationId: string,
    country: string | null,
  ): Promise<void> {
    if (country)
      await this.redis.set(
        runKey(simulationId),
        country,
        'EX',
        RUN_TTL_SECONDS,
      );
  }

  /** Verdict for background work on a project. The demo belongs to no visitor, so it gets "unknown". */
  async forProject(projectId: string): Promise<RegionVerdict> {
    return this.resolve(projectId, null);
  }

  /** Verdict for work on an incident. */
  async forIncident(incident: {
    projectId: string;
    correlationId: string | null;
  }): Promise<RegionVerdict> {
    return this.resolve(incident.projectId, incident.correlationId);
  }

  private async resolve(
    projectId: string,
    correlationId: string | null,
  ): Promise<RegionVerdict> {
    try {
      const project = await this.db.getRepository(Project).findOne({
        where: { id: projectId },
        relations: { user: true },
        select: { id: true, isDemo: true, user: { id: true, country: true } },
      });
      if (!project?.isDemo) return this.gate.verdict(project?.user.country);
      const country = correlationId
        ? await this.redis.get(runKey(correlationId))
        : null;
      return this.gate.verdict(parseCountry(country));
    } catch (error) {
      this.logger.warn(
        `Region of project ${projectId} is unknown, AI stays off: ${errorMessage(error)}`,
      );
      return this.gate.verdict(null);
    }
  }
}
