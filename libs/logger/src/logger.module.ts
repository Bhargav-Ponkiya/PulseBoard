import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IncomingMessage } from 'http';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { CORRELATION_HEADER, getCorrelationId } from '@app/common';

const REDACTED_HEADERS = [
  'authorization',
  'cookie',
  'set-cookie',
  'x-internal-secret',
  'x-api-key',
  'x-hub-signature-256',
];

/**
 * Structured JSON logs (pretty-printed in development). Every line carries the
 * current correlation id, so one simulated incident can be followed across all
 * four services by searching for a single id.
 */
@Global()
@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      useFactory: (config: ConfigService) => {
        const isDev = config.get<string>('NODE_ENV') === 'development';
        return {
          pinoHttp: {
            level: config.get<string>('LOG_LEVEL') ?? 'info',
            formatters: { level: (label: string) => ({ level: label }) },
            mixin: () => {
              const correlationId = getCorrelationId();
              return correlationId ? { correlationId } : {};
            },
            redact: {
              paths: REDACTED_HEADERS.map((h) => `req.headers["${h}"]`),
              remove: true,
            },
            serializers: {
              req: (req: { method: string; url: string }) => ({
                method: req.method,
                url: req.url,
              }),
              res: (res: { statusCode: number }) => ({
                statusCode: res.statusCode,
              }),
            },
            genReqId: (req: IncomingMessage) => {
              const header = req.headers[CORRELATION_HEADER];
              return (
                (Array.isArray(header) ? header[0] : header) ??
                getCorrelationId() ??
                'none'
              );
            },
            autoLogging: {
              ignore: (req: IncomingMessage) =>
                (req.url ?? '').startsWith('/health') ||
                (req.url ?? '').startsWith('/sse'),
            },
            customLogLevel: (
              _req: IncomingMessage,
              res: { statusCode: number },
              err?: Error,
            ) =>
              err || res.statusCode >= 500
                ? 'error'
                : res.statusCode >= 400
                  ? 'warn'
                  : 'info',
            transport: isDev
              ? {
                  target: 'pino-pretty',
                  options: { singleLine: true, colorize: true },
                }
              : undefined,
          },
        };
      },
      inject: [ConfigService],
    }),
  ],
  exports: [PinoLoggerModule],
})
export class LoggerModule {}
