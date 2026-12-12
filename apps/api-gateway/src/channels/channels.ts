import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUrl,
  Length,
} from 'class-validator';
import { Repository } from 'typeorm';
import {
  assertPublicHttpUrl,
  AuthUser,
  createSafeLookup,
  CurrentUser,
  RateLimit,
  UnsafeUrlError,
} from '@app/common';
import { AlertChannel, ChannelType } from '@app/database';
import { ProjectAccessService } from '../projects/project-access.service';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateChannelDto {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name: string;

  @IsEnum(ChannelType)
  type: ChannelType;

  @Transform(trim)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'Webhook URLs must use https' },
  )
  webhookUrl: string;
}

export class UpdateChannelDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'Webhook URLs must use https' },
  )
  webhookUrl?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export interface ChannelView {
  id: string;
  name: string;
  type: ChannelType;
  /** Only the host is returned; webhook URLs contain secrets. */
  webhookHost: string;
  isActive: boolean;
  lastDeliveryAt: string | null;
  lastDeliveryStatus: number | null;
  lastDeliveryError: string | null;
  createdAt: string;
}

const MAX_CHANNELS = 10;

@Injectable()
export class ChannelsService {
  private readonly lookup = createSafeLookup(false);

  constructor(
    @InjectRepository(AlertChannel)
    private readonly channels: Repository<AlertChannel>,
    private readonly access: ProjectAccessService,
  ) {}

  /** Lists alert channels (URLs masked). */
  async list(user: AuthUser, projectId: string): Promise<ChannelView[]> {
    await this.access.require(user, projectId);
    const rows = await this.channels.find({
      where: { projectId },
      order: { createdAt: 'ASC' },
    });
    return rows.map(toView);
  }

  /** Adds a Discord, Slack or generic webhook channel. */
  async create(
    user: AuthUser,
    projectId: string,
    dto: CreateChannelDto,
  ): Promise<ChannelView> {
    await this.access.require(user, projectId);
    if ((await this.channels.count({ where: { projectId } })) >= MAX_CHANNELS) {
      throw new BadRequestException(
        `A project can have up to ${MAX_CHANNELS} channels.`,
      );
    }
    await this.assertUrl(dto.webhookUrl);
    const saved = await this.channels.save(
      this.channels.create({ projectId, ...dto, isActive: true }),
    );
    return toView(saved);
  }

  /** Updates a channel. */
  async update(
    user: AuthUser,
    projectId: string,
    channelId: string,
    dto: UpdateChannelDto,
  ): Promise<ChannelView> {
    const channel = await this.require(user, projectId, channelId);
    if (dto.webhookUrl) await this.assertUrl(dto.webhookUrl);
    Object.assign(channel, dto);
    return toView(await this.channels.save(channel));
  }

  /** Deletes a channel. */
  async remove(
    user: AuthUser,
    projectId: string,
    channelId: string,
  ): Promise<void> {
    const channel = await this.require(user, projectId, channelId);
    await this.channels.delete({ id: channel.id });
  }

  /** Sends a test message and records the delivery result. */
  async test(
    user: AuthUser,
    projectId: string,
    channelId: string,
  ): Promise<ChannelView> {
    const channel = await this.require(user, projectId, channelId);
    const text =
      'PulseBoard test notification: this channel will receive incident alerts.';
    const body =
      channel.type === ChannelType.DISCORD
        ? { username: 'PulseBoard', content: text }
        : channel.type === ChannelType.SLACK
          ? { text }
          : { event: 'test', message: text };
    let status: number | null = null;
    let error: string | null = null;
    try {
      const res = await axios.post(channel.webhookUrl, body, {
        timeout: 8000,
        maxRedirects: 0,
        lookup: this.lookup,
        validateStatus: () => true,
      });
      status = res.status;
      if (res.status >= 300) error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : 'delivery failed';
    }
    channel.lastDeliveryAt = new Date();
    channel.lastDeliveryStatus = status;
    channel.lastDeliveryError = error;
    return toView(await this.channels.save(channel));
  }

  private async require(
    user: AuthUser,
    projectId: string,
    channelId: string,
  ): Promise<AlertChannel> {
    await this.access.require(user, projectId);
    const channel = await this.channels.findOne({
      where: { id: channelId, projectId },
    });
    if (!channel) throw new NotFoundException('Channel not found');
    return channel;
  }

  private async assertUrl(url: string): Promise<void> {
    try {
      await assertPublicHttpUrl(url);
    } catch (error) {
      if (error instanceof UnsafeUrlError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }
}

function toView(c: AlertChannel): ChannelView {
  let host = '';
  try {
    host = new URL(c.webhookUrl).host;
  } catch {
    host = 'invalid';
  }
  return {
    id: c.id,
    name: c.name,
    type: c.type,
    webhookHost: host,
    isActive: c.isActive,
    lastDeliveryAt: c.lastDeliveryAt?.toISOString() ?? null,
    lastDeliveryStatus: c.lastDeliveryStatus,
    lastDeliveryError: c.lastDeliveryError,
    createdAt: c.createdAt.toISOString(),
  };
}

@Controller('projects/:projectId/channels')
export class ChannelsController {
  constructor(private readonly channels: ChannelsService) {}

  /** Lists channels. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<ChannelView[]> {
    return this.channels.list(user, projectId);
  }

  /** Creates a channel. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateChannelDto,
  ): Promise<ChannelView> {
    return this.channels.create(user, projectId, dto);
  }

  /** Updates a channel. */
  @Patch(':channelId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Body() dto: UpdateChannelDto,
  ): Promise<ChannelView> {
    return this.channels.update(user, projectId, channelId, dto);
  }

  /** Deletes a channel. */
  @Delete(':channelId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
  ): Promise<void> {
    return this.channels.remove(user, projectId, channelId);
  }

  /** Sends a test notification. */
  @RateLimit({ name: 'channels:test', limit: 10, windowSeconds: 600 })
  @Post(':channelId/test')
  test(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
  ): Promise<ChannelView> {
    return this.channels.test(user, projectId, channelId);
  }
}
