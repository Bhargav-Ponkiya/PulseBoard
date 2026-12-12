import {
  All,
  BadGatewayException,
  Controller,
  NotFoundException,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { CORRELATION_HEADER, Public } from '@app/common';

const FORWARDED_HEADERS = [
  'content-type',
  'x-api-key',
  'authorization',
  CORRELATION_HEADER,
  'user-agent',
];

/**
 * In the single-container deployment only the gateway is public, so /ingest/*
 * is forwarded to the ingestor on the internal network. Authentication, rate
 * limiting and validation all happen in the ingestor.
 */
@Public()
@Controller('ingest')
export class IngestProxyController {
  constructor(private readonly config: ConfigService) {}

  /** Forwards one ingest request and relays the response. */
  @All('*path')
  async forward(@Req() req: Request, @Res() res: Response): Promise<void> {
    const target = this.config.get<string>('INGEST_PROXY_TARGET');
    if (!target)
      throw new NotFoundException(
        'Ingestion is served by the ingestor service at this deployment',
      );
    const headers: Record<string, string> = {};
    for (const name of FORWARDED_HEADERS) {
      const value = req.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    headers['x-forwarded-for'] = req.ip ?? '';
    try {
      const upstream = await fetch(
        `${target.replace(/\/$/, '')}${req.originalUrl}`,
        {
          method: req.method,
          headers,
          body: ['GET', 'HEAD'].includes(req.method)
            ? undefined
            : JSON.stringify(req.body ?? {}),
          signal: AbortSignal.timeout(15000),
        },
      );
      res.status(upstream.status);
      const type = upstream.headers.get('content-type');
      if (type) res.setHeader('content-type', type);
      const retry = upstream.headers.get('retry-after');
      if (retry) res.setHeader('retry-after', retry);
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      throw new BadGatewayException(
        'The ingestor is not reachable yet. Retry in a few seconds.',
      );
    }
  }
}
