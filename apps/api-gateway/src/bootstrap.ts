import { INestApplication, Logger } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { bootstrapService, visitorMiddleware } from '@app/common';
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
      const config = nest.get(ConfigService);
      const proxySecret = config.get<string>('PROXY_SECRET');
      if (!proxySecret && config.get<boolean>('REGION_GATE') !== false)
        new Logger('RegionGate').warn(
          'PROXY_SECRET is not set, so no visitor has a known country and AI stays off for everyone',
        );
      nest.use(visitorMiddleware(proxySecret));
      nest.use(cookieParser());
      nest.useBodyParser('json', { limit: '256kb' });
    },
  });
  app.get(EventPublisher).setSource(GATEWAY_SERVICE_NAME);
  return app;
}
