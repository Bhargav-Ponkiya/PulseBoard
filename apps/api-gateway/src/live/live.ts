import {
  Controller,
  Get,
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleDestroy,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Response } from 'express';
import Redis from 'ioredis';
import { AuthUser, createRedisClient, CurrentUser, Public } from '@app/common';
import { liveChannel } from '@app/contracts';
import { ProjectAccessService } from '../projects/project-access.service';

interface StreamTokenPayload {
  sub: string;
  pid: string;
  purpose: 'sse';
}

const HEARTBEAT_MS = 25_000;
const MAX_STREAM_MS = 30 * 60_000;

/**
 * Fans Redis pub/sub messages out to browsers. One subscriber connection is
 * shared by all streams; each project channel is subscribed while at least
 * one browser is watching it.
 */
@Injectable()
export class LiveHub implements OnModuleDestroy, OnApplicationShutdown {
  private readonly logger = new Logger(LiveHub.name);
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<
    string,
    Set<(message: string) => void>
  >();

  private readonly streams = new Set<Response>();

  constructor(private readonly config: ConfigService) {}

  /** Tracks an open stream so shutdown can end it. */
  track(res: Response): void {
    this.streams.add(res);
    res.on('close', () => this.streams.delete(res));
  }

  /** Ends open streams first: the HTTP server waits for them before it closes. Browsers reconnect. */
  onModuleDestroy(): void {
    for (const res of this.streams) res.end();
  }

  private connection(): Redis {
    if (!this.subscriber) {
      this.subscriber = createRedisClient(
        this.config.getOrThrow<string>('REDIS_URL'),
        'live-subscriber',
      );
      this.subscriber.on('message', (channel: string, message: string) => {
        for (const listener of this.listeners.get(channel) ?? [])
          listener(message);
      });
    }
    return this.subscriber;
  }

  /** Registers a listener for a project's channel; returns an unsubscribe function. */
  async subscribe(
    projectId: string,
    listener: (message: string) => void,
  ): Promise<() => Promise<void>> {
    const channel = liveChannel(projectId);
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
      await this.connection().subscribe(channel);
    }
    set.add(listener);
    return async () => {
      const current = this.listeners.get(channel);
      current?.delete(listener);
      if (current && current.size === 0) {
        this.listeners.delete(channel);
        await this.connection()
          .unsubscribe(channel)
          .catch(() => undefined);
      }
    };
  }

  /** Number of open streams (for the status page). */
  streamCount(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  /** Closes the subscriber connection. */
  async onApplicationShutdown(): Promise<void> {
    await this.subscriber?.quit().catch(() => undefined);
  }
}

@Controller('projects/:projectId/live')
export class LiveController {
  constructor(
    private readonly hub: LiveHub,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly access: ProjectAccessService,
  ) {}

  /**
   * Issues a 60-second token for opening the stream. EventSource cannot send
   * an Authorization header, so the token goes in the query string instead of
   * the long-lived access token.
   */
  @Get('token')
  async token(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<{ token: string; expiresIn: number }> {
    await this.access.require(user, projectId);
    const payload: StreamTokenPayload = {
      sub: user.id,
      pid: projectId,
      purpose: 'sse',
    };
    const token = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_SECRET'),
      expiresIn: 60,
      algorithm: 'HS256',
    });
    return { token, expiresIn: 60 };
  }

  /** Server-Sent Events stream of live logs, metrics and incident updates for one project. */
  @Public()
  @Get('stream')
  async stream(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query('token') token: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    let payload: StreamTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<StreamTokenPayload>(token ?? '', {
        secret: this.config.getOrThrow<string>('JWT_SECRET'),
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException('Stream token is missing or expired');
    }
    if (payload.purpose !== 'sse' || payload.pid !== projectId)
      throw new UnauthorizedException('Invalid stream token');

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    this.hub.track(res);
    res.write(`retry: 3000\n\n`);
    res.write(`event: ready\ndata: {"projectId":"${projectId}"}\n\n`);

    const unsubscribe = await this.hub.subscribe(projectId, (message) => {
      res.write(`data: ${message}\n\n`);
    });
    const heartbeat = setInterval(() => res.write(`: ping\n\n`), HEARTBEAT_MS);
    // Streams are recycled periodically; EventSource reconnects with a fresh token.
    const maxAge = setTimeout(() => res.end(), MAX_STREAM_MS);
    res.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(maxAge);
      void unsubscribe();
    });
  }
}
