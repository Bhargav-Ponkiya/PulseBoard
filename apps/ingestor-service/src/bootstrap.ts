import { INestApplication } from '@nestjs/common';
import { bootstrapService } from '@app/common';
import { splitList } from '@app/config';
import { EventPublisher } from '@app/rabbitmq';
import { IngestorModule } from './ingestor.module';

export const INGESTOR_SERVICE_NAME = 'ingestor-service';

/** Starts the ingestor (standalone or inside the demo runtime). */
export async function bootstrapIngestor(
  port?: number,
  host?: string,
): Promise<INestApplication> {
  const app = await bootstrapService(IngestorModule, {
    name: INGESTOR_SERVICE_NAME,
    defaultPort: 3003,
    port,
    host,
    // The ingest API is called from users' backends and, optionally, browsers.
    corsOrigins: (config) => {
      const origins = splitList(config.get<string>('INGEST_CORS_ORIGINS'));
      return origins.length === 0 || origins.includes('*') ? '*' : origins;
    },
    configure: (nest) => {
      nest.useBodyParser('json', { limit: '256kb' });
    },
  });
  app.get(EventPublisher).setSource(INGESTOR_SERVICE_NAME);
  return app;
}
