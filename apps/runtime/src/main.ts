import { INestApplication, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { z } from 'zod';
import { closeOnSignal } from '@app/common';
import { validateEnv } from '@app/config';
import { runMigrations } from '@app/database';
import { bootstrapAlert } from '../../alert-service/src/bootstrap';
import { bootstrapGateway } from '../../api-gateway/src/bootstrap';
import { bootstrapIngestor } from '../../ingestor-service/src/bootstrap';
import { bootstrapPoller } from '../../poller-service/src/bootstrap';

const runtimeEnv = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1),
  INGESTOR_INTERNAL_PORT: z.coerce.number().int().positive().default(3103),
  ALERT_INTERNAL_PORT: z.coerce.number().int().positive().default(3104),
  POLLER_INTERNAL_PORT: z.coerce.number().int().positive().default(3102),
});

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv(runtimeEnv, 'runtime'),
    }),
  ],
})
class RuntimeConfigModule {}

/**
 * Single-container runtime for free hosting: starts the four microservices in
 * one Node process. They are still separate Nest applications with their own
 * modules, HTTP servers and RabbitMQ consumers, and they still communicate only
 * through RabbitMQ, Redis and the databases; only the gateway is public. The
 * same images can run as four separate services with no code change.
 */
async function main(): Promise<void> {
  const logger = new Logger('Runtime');
  const context = await NestFactory.createApplicationContext(
    RuntimeConfigModule,
    { logger: ['error', 'warn'] },
  );
  const config = context.get(ConfigService);
  const ports = {
    gateway: config.getOrThrow<number>('PORT'),
    ingestor: config.getOrThrow<number>('INGESTOR_INTERNAL_PORT'),
    alert: config.getOrThrow<number>('ALERT_INTERNAL_PORT'),
    poller: config.getOrThrow<number>('POLLER_INTERNAL_PORT'),
  };
  const databaseUrl = config.getOrThrow<string>('DATABASE_URL');
  await context.close();

  // Schema first, so no service ever queries a table that is still being migrated.
  const migrationStart = Date.now();
  const applied = await runMigrations(databaseUrl);
  logger.log(
    `Migrations: ${applied.length ? applied.join(', ') : 'none pending'} (${Date.now() - migrationStart} ms)`,
  );

  const started = Date.now();
  const timings: Record<string, number> = {};
  const running: Array<{ name: string; app: INestApplication }> = [];
  const time = async (
    name: string,
    start: () => Promise<INestApplication>,
  ): Promise<void> => {
    const t = Date.now();
    // Last started, first stopped: the gateway stops accepting work before the consumers go.
    running.unshift({ name, app: await start() });
    timings[name] = Date.now() - t;
  };
  // Consumers first, the public gateway last: when the port opens, the pipeline is ready.
  await time('ingestor-service', () =>
    bootstrapIngestor(ports.ingestor, '127.0.0.1'),
  );
  await time('alert-service', () => bootstrapAlert(ports.alert, '127.0.0.1'));
  await time('poller-service', () =>
    bootstrapPoller(ports.poller, '127.0.0.1'),
  );
  await time('api-gateway', () => bootstrapGateway(ports.gateway, '0.0.0.0'));
  closeOnSignal(running);
  logger.log(
    `All services up in ${Date.now() - started} ms ${JSON.stringify(timings)}`,
  );
}

void main();
