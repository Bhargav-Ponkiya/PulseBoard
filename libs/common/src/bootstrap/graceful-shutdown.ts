import { INestApplication, Logger } from '@nestjs/common';

/** Render sends SIGKILL 30 s after SIGTERM; leave room to report what hung. */
const DEADLINE_MS = 25_000;

/**
 * Closes the apps one after another on SIGTERM or SIGINT, then exits. Order
 * matters: list whatever feeds the others first, so consumers can finish the
 * messages already sent to them. A message still unfinished at the deadline is
 * unacknowledged, so RabbitMQ delivers it again after the restart.
 */
export function closeOnSignal(
  apps: Array<{ name: string; app: INestApplication }>,
): void {
  const logger = new Logger('Shutdown');
  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    let current = '';
    const started = Date.now();
    setTimeout(() => {
      logger.error(`${current} did not close within ${DEADLINE_MS} ms`);
      process.exit(1);
    }, DEADLINE_MS).unref();
    for (const { name, app } of apps) {
      current = name;
      const start = Date.now();
      try {
        await app.close();
        logger.log(`${name} closed in ${Date.now() - start} ms`);
      } catch (error) {
        logger.error(
          `${name} failed to close cleanly`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    logger.log(`Stopped on ${signal} in ${Date.now() - started} ms`);
    process.exit(0);
  };
  process.on('SIGTERM', (signal) => void shutdown(signal));
  process.on('SIGINT', (signal) => void shutdown(signal));
}
