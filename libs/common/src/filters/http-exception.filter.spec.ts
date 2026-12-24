import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  Logger,
} from '@nestjs/common';
import { ApiErrorResponse } from '../interfaces/api-response.interface';
import { HttpExceptionFilter } from './http-exception.filter';

function run(exception: unknown): { status: number; body: ApiErrorResponse } {
  let status = 0;
  let body: ApiErrorResponse | undefined;
  const response = {
    status(code: number) {
      status = code;
      return this;
    },
    json(value: ApiErrorResponse) {
      body = value;
    },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: 'GET', url: '/x' }),
    }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(exception, host);
  if (!body) throw new Error('no response sent');
  return { status, body };
}

describe('HttpExceptionFilter', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('hides the text of unexpected errors', () => {
    const { status, body } = run(
      new Error('connect ECONNREFUSED db.internal:5432'),
    );
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('db.internal');
  });

  it('keeps intentional messages and validation details', () => {
    expect(run(new BadRequestException('No')).body.error.message).toBe('No');
    expect(
      run(new BadRequestException({ message: ['a must be b'] })).body.error,
    ).toMatchObject({ message: 'Validation failed', details: ['a must be b'] });
  });

  it('passes the readiness report through on 503', () => {
    const report = {
      status: 'degraded',
      checks: [{ name: 'redis', ok: false }],
    };
    const { status, body } = run(new HttpException(report, 503));
    expect(status).toBe(503);
    expect(body.error.details).toEqual(report);
  });
});
