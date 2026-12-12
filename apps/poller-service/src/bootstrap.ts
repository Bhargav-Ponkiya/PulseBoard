import { INestApplication } from '@nestjs/common';
import { bootstrapService } from '@app/common';
import { EventPublisher } from '@app/rabbitmq';
import { PollerModule } from './poller.module';

export const POLLER_SERVICE_NAME = 'poller-service';

/** Starts the poller (standalone or inside the demo runtime). */
export async function bootstrapPoller(
  port?: number,
  host?: string,
): Promise<INestApplication> {
  const app = await bootstrapService(PollerModule, {
    name: POLLER_SERVICE_NAME,
    defaultPort: 3002,
    port,
    host,
  });
  app.get(EventPublisher).setSource(POLLER_SERVICE_NAME);
  return app;
}
