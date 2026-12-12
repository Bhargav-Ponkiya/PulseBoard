import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { CORRELATION_HEADER, runWithCorrelation } from './correlation';

const SAFE_ID = /^[\w.-]{8,128}$/;

/** Accepts an incoming correlation id (or creates one) and echoes it back. */
@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming =
      req.headers[CORRELATION_HEADER] ?? req.headers['x-request-id'];
    const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
    const correlationId =
      candidate && SAFE_ID.test(candidate) ? candidate : randomUUID();
    req.headers[CORRELATION_HEADER] = correlationId;
    res.setHeader('X-Correlation-Id', correlationId);
    runWithCorrelation(correlationId, () => next());
  }
}
