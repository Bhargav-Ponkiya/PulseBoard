import 'reflect-metadata';
import { config } from 'dotenv';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { ENTITIES } from './entities';
import { MIGRATIONS } from './migrations';

// Standalone TypeORM CLI entry point (outside Nest, so ConfigService is not available).
config({ path: join(process.cwd(), '.env') });

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is not set');
}

export const AppDataSource = new DataSource({
  type: 'postgres',
  url,
  synchronize: false,
  logging: ['error', 'warn', 'migration'],
  entities: ENTITIES,
  migrations: MIGRATIONS,
});
