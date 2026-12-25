import {
  All,
  BadRequestException,
  Controller,
  ForbiddenException,
  Logger,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { Response } from 'express';
import { clientIp, Public, sha256, VisitorRequest } from '@app/common';
import { splitList } from '@app/config';
import { DemoService } from '../demo/demo.service';
import { McpScope, McpTokensService } from './mcp-tokens.service';
import { McpToolsService } from './mcp-tools.service';
import { tooManyRequests, WindowLimiter } from './window-limiter';

const REQUESTS_PER_MINUTE = 60;

/**
 * Remote MCP endpoint (Streamable HTTP, stateless). `/mcp` needs a project
 * token. `/mcp/demo` needs none: it can only read the public sample project,
 * whose text is fixed, and it never calls a model.
 */
@Public()
@Controller('mcp')
export class McpController {
  private readonly logger = new Logger(McpController.name);
  private readonly limiter = new WindowLimiter(REQUESTS_PER_MINUTE, 60);
  private readonly origins: string[];

  constructor(
    private readonly tokens: McpTokensService,
    private readonly tools: McpToolsService,
    private readonly demo: DemoService,
    config: ConfigService,
  ) {
    this.origins = splitList(config.get<string>('FRONTEND_URL'));
  }

  /** Serves the shared demo project. */
  @All('demo')
  async demoProject(
    @Req() req: VisitorRequest,
    @Res() res: Response,
  ): Promise<void> {
    this.checkOrigin(req);
    this.limit(`demo:${clientIp(req)}`, res);
    const { user, projectId } = await this.demo.workspace();
    await this.serve({ user, projectId }, req, res);
  }

  /** Serves the project the bearer token belongs to. */
  @All()
  async project(
    @Req() req: VisitorRequest,
    @Res() res: Response,
  ): Promise<void> {
    this.checkOrigin(req);
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    let scope: McpScope | null = null;
    if (token && this.tokens.wasIssued(token)) {
      // Before the database, so a revoked token cannot be used to load it.
      this.limit(`token:${sha256(token)}`, res);
      scope = await this.tokens.resolve(token);
    }
    if (!scope) {
      res.setHeader(
        'WWW-Authenticate',
        token ? 'Bearer error="invalid_token"' : 'Bearer',
      );
      throw new UnauthorizedException(
        'This PulseBoard token is missing, wrong or revoked. Create one on the project’s settings page.',
      );
    }
    await this.serve(scope, req, res);
  }

  private async serve(
    scope: McpScope,
    req: VisitorRequest,
    res: Response,
  ): Promise<void> {
    // Only a retired protocol revision had batches, and one could hold 100 calls behind one rate-limit hit.
    if (Array.isArray(req.body))
      throw new BadRequestException('Send one MCP message per request.');
    const handler = createMcpHandler(
      () => this.tools.server(scope, req.visitorCountry ?? null),
      {
        responseMode: 'json',
        // Nothing here changes during a session, and open streams would hold connections.
        maxSubscriptions: 0,
        onerror: (error) => this.logger.debug(`MCP request: ${error.message}`),
      },
    );
    await toNodeHandler(handler)(req, res, req.body);
  }

  /** The MCP specification requires this against DNS rebinding. Command-line clients send no Origin. */
  private checkOrigin(req: VisitorRequest): void {
    const { origin } = req.headers;
    if (origin && !this.origins.includes(origin))
      throw new ForbiddenException('This origin may not use the MCP endpoint.');
  }

  private limit(key: string, res: Response): void {
    const seconds = this.limiter.hit(key);
    if (seconds === 0) return;
    res.setHeader('Retry-After', seconds);
    throw tooManyRequests(seconds);
  }
}
