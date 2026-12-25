import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { getCorrelationId } from '../correlation/correlation';
import { errorMessage } from '../errors/error-message';
import { ApiErrorResponse } from '../interfaces/api-response.interface';

function getErrorCode(status: number, defaultCode: string): string {
  const codes: Record<number, string> = {
    [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
    [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
    [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
    [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
    [HttpStatus.CONFLICT]: 'CONFLICT',
    [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
    [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
    451: 'REGION_RESTRICTED',
    [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_ERROR',
    [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
  };
  return codes[status] ?? defaultCode;
}

/** Receives unexpected server errors, e.g. to record them in PulseBoard itself. */
export interface ErrorReporter {
  report(message: string, stack?: string): void;
}
export const ERROR_REPORTER = Symbol('ERROR_REPORTER');

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly reporter?: ErrorReporter) {}

  /** Converts any thrown value into the standard error envelope. */
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    let message = 'Internal server error';
    let details: unknown = undefined;

    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
    } else if (exceptionResponse && typeof exceptionResponse === 'object') {
      const resp = exceptionResponse as Record<string, unknown>;
      if (Array.isArray(resp.message)) {
        message = 'Validation failed';
        details = resp.message;
      } else if (typeof resp.message === 'string') {
        message = resp.message;
      } else if (status === 503 && Array.isArray(resp.checks)) {
        message = 'One or more dependencies are unavailable';
        details = resp;
      }
    }
    // Unexpected errors keep the generic message: their text can reveal hosts,
    // queries or file paths. The correlation id links the client to the logs.
    const correlationId = getCorrelationId();

    const errorResponse: ApiErrorResponse = {
      success: false,
      error: {
        code: getErrorCode(status, 'UNKNOWN'),
        message,
        ...(details !== undefined ? { details } : {}),
        ...(status >= 500 && correlationId ? { correlationId } : {}),
      },
      timestamp: new Date().toISOString(),
    };

    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.url} — ${exception instanceof Error ? exception.message : message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }
    // 503s are deliberate (paused demo, readiness probes); only bugs are reported.
    if (!(exception instanceof HttpException)) {
      this.reporter?.report(
        `${request.method} ${request.path} failed: ${errorMessage(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(status).json(errorResponse);
  }
}
