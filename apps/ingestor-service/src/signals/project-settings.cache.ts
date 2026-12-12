import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Project } from '@app/database';

export interface ProjectAlertSettings {
  exists: boolean;
  threshold: number;
  windowSeconds: number;
  isDemo: boolean;
}

const TTL_MS = 60_000;

/** Caches per-project alert settings for a minute, so alerting does not query Postgres per log batch. */
@Injectable()
export class ProjectSettingsCache {
  private readonly cache = new Map<
    string,
    { value: ProjectAlertSettings; expiresAt: number }
  >();

  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
  ) {}

  /** Returns the project's alert threshold and window. */
  async get(projectId: string): Promise<ProjectAlertSettings> {
    const hit = this.cache.get(projectId);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    const project = await this.projects.findOne({
      where: { id: projectId },
      select: {
        id: true,
        alertErrorThreshold: true,
        alertWindowSeconds: true,
        isDemo: true,
      },
    });
    const value: ProjectAlertSettings = project
      ? {
          exists: true,
          threshold: project.alertErrorThreshold,
          windowSeconds: project.alertWindowSeconds,
          isDemo: project.isDemo,
        }
      : { exists: false, threshold: 5, windowSeconds: 60, isDemo: false };
    this.cache.set(projectId, { value, expiresAt: Date.now() + TTL_MS });
    return value;
  }
}
