import { INestApplication } from '@nestjs/common';
import { bootstrapService } from '@app/common';
import { EventPublisher } from '@app/rabbitmq';
import { AlertModule } from './alert.module';

export const ALERT_SERVICE_NAME = 'alert-service';

/** Starts the alert service (standalone or inside the demo runtime). */
export async function bootstrapAlert(
  port?: number,
  host?: string,
): Promise<INestApplication> {
  const app = await bootstrapService(AlertModule, {
    name: ALERT_SERVICE_NAME,
    defaultPort: 3004,
    port,
    host,
  });
  app.get(EventPublisher).setSource(ALERT_SERVICE_NAME);
  return app;
}
