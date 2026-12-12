import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '@app/common';
import { Project } from '@app/database';

/** Resolves a project the user may access (404 for anything else, so ids are not probeable). */
@Injectable()
export class ProjectAccessService {
  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
  ) {}

  /** Returns the project if the user owns it. */
  async require(user: AuthUser, projectId: string): Promise<Project> {
    const project = await this.projects.findOne({
      where: { id: projectId, userId: user.id },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }
}
