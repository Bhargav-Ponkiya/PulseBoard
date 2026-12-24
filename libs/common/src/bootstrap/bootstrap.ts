import { INestApplication, Logger, Type, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger as PinoLogger } from 'nestjs-pino';
import { CorrelationMiddleware } from '../correlation/correlation.middleware';
import {
  ERROR_REPORTER,
  ErrorReporter,
  HttpExceptionFilter,
} from '../filters/http-exception.filter';
import { ResponseInterceptor } from '../interceptors/response.interceptor';

export interface BootstrapOptions {
  /** Service name used in logs and health output. */
  name: string;
  /** Port to listen on; defaults to the PORT env var, then `defaultPort`. */
  port?: number;
  defaultPort: number;
  /** Host to bind; the demo runtime binds internal services to 127.0.0.1. */
  host?: string;
  /** Allowed browser origins; omit for services browsers never call. */
  corsOrigins?: string[] | '*' | ((config: ConfigService) => string[] | '*');
  /** Keep the raw request body (needed for webhook signature checks). */
  rawBody?: boolean;
  configure?: (app: NestExpressApplication) => void | Promise<void>;
}

/**
 * Creates and starts one PulseBoard service with the shared production
 * settings: structured logs, validation and the error envelope. The caller
 * decides how it stops; see `closeOnSignal`.
 */
export async function bootstrapService(
  module: Type<unknown>,
  options: BootstrapOptions,
): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(module, {
    bufferLogs: true,
    rawBody: options.rawBody ?? false,
  });
  app.useLogger(app.get(PinoLogger));
  const config = app.get(ConfigService);

  app.disable('x-powered-by');
  const correlation = new CorrelationMiddleware();
  app.use(correlation.use.bind(correlation));
  if (
    config.get<boolean>('TRUST_PROXY') ||
    config.get<string>('NODE_ENV') === 'production'
  ) {
    app.set('trust proxy', 1);
  }
  const origins =
    typeof options.corsOrigins === 'function'
      ? options.corsOrigins(config)
      : options.corsOrigins;
  if (origins) {
    app.enableCors({
      origin: origins === '*' ? true : origins,
      credentials: origins !== '*',
      exposedHeaders: ['X-Correlation-Id', 'Retry-After'],
      maxAge: 600,
    });
  }
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(
    new HttpExceptionFilter(
      app.get<ErrorReporter>(ERROR_REPORTER, { strict: false }),
    ),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  if (options.configure) await options.configure(app);

  const port =
    options.port ?? config.get<number>('PORT') ?? options.defaultPort;
  await app.listen(port, options.host ?? '0.0.0.0');
  new Logger('Bootstrap').log(
    `${options.name} listening on ${options.host ?? '0.0.0.0'}:${port}`,
  );
  return app;
}
