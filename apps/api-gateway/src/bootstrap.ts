import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { bootstrapService, visitorIpMiddleware } from '@app/common';
import { splitList } from '@app/config';
import { EventPublisher } from '@app/rabbitmq';
import { AppModule } from './app.module';

export const GATEWAY_SERVICE_NAME = 'api-gateway';

/** Starts the API gateway (standalone or inside the demo runtime). */
export async function bootstrapGateway(
  port?: number,
  host?: string,
): Promise<INestApplication> {
  const app = await bootstrapService(AppModule, {
    name: GATEWAY_SERVICE_NAME,
    defaultPort: 3001,
    port,
    host,
    rawBody: true,
    corsOrigins: (config) => splitList(config.get<string>('FRONTEND_URL')),
    configure: (nest) => {
      nest.use(
        visitorIpMiddleware(
          nest.get(ConfigService).get<string>('PROXY_SECRET'),
        ),
      );
      nest.use(cookieParser());
      nest.useBodyParser('json', { limit: '256kb' });
    },
  });
  app.get(EventPublisher).setSource(GATEWAY_SERVICE_NAME);
  return app;
}
