import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { AuthUser, CurrentUser } from '@app/common';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import {
  ProjectsService,
  ProjectView,
  RevealedSecret,
} from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  /** Lists the user's projects. */
  @Get()
  list(@CurrentUser() user: AuthUser): Promise<ProjectView[]> {
    return this.projects.list(user);
  }

  /** Creates a project; the response includes the API key once. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateProjectDto,
  ): Promise<{ project: ProjectView; apiKey: RevealedSecret }> {
    return this.projects.create(user, dto);
  }

  /** One project. */
  @Get(':projectId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<ProjectView> {
    return this.projects.get(user, projectId);
  }

  /** Updates a project. */
  @Patch(':projectId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: UpdateProjectDto,
  ): Promise<ProjectView> {
    return this.projects.update(user, projectId, dto);
  }

  /** Deletes a project. */
  @Delete(':projectId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<void> {
    return this.projects.remove(user, projectId);
  }

  /** Rotates the ingest API key. */
  @Post(':projectId/api-key')
  rotateKey(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<RevealedSecret> {
    return this.projects.rotateApiKey(user, projectId);
  }

  /** Creates the GitHub webhook secret. */
  @Post(':projectId/github-webhook')
  webhook(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<{ url: string; secret: RevealedSecret }> {
    return this.projects.createWebhookSecret(user, projectId);
  }
}
