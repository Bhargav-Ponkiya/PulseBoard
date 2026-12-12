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
import { CreateMonitorDto, UpdateMonitorDto } from './monitor.dto';
import { MonitorsService, MonitorView } from './monitors.service';

@Controller('projects/:projectId/monitors')
export class MonitorsController {
  constructor(private readonly monitors: MonitorsService) {}

  /** Lists monitors with 24h stats. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<MonitorView[]> {
    return this.monitors.list(user, projectId);
  }

  /** Creates a monitor. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateMonitorDto,
  ): Promise<MonitorView> {
    return this.monitors.create(user, projectId, dto);
  }

  /** Updates a monitor. */
  @Patch(':monitorId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @Body() dto: UpdateMonitorDto,
  ): Promise<MonitorView> {
    return this.monitors.update(user, projectId, monitorId, dto);
  }

  /** Deletes a monitor. */
  @Delete(':monitorId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
  ): Promise<void> {
    return this.monitors.remove(user, projectId, monitorId);
  }

  /** Runs a check now. */
  @Post(':monitorId/check')
  @HttpCode(HttpStatus.ACCEPTED)
  checkNow(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
  ): Promise<{ queued: true }> {
    return this.monitors.checkNow(user, projectId, monitorId);
  }
}
