import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ENTITIES } from './entities';
import { MIGRATIONS } from './migrations';

/**
 * Postgres (TypeORM) and MongoDB (Mongoose) connections. The schema is owned
 * by migrations only (`synchronize` is off); the API gateway runs them on boot
 * when RUN_MIGRATIONS=true, the other services never do.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'),
        entities: ENTITIES,
        migrations: MIGRATIONS,
        migrationsRun: config.get<boolean>('RUN_MIGRATIONS') === true,
        migrationsTransactionMode: 'each',
        synchronize: false,
        logging: ['error', 'warn', 'migration'],
        extra: {
          max: config.get<number>('DB_POOL_SIZE') ?? 5,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 10000,
        },
        retryAttempts: 10,
        retryDelay: 3000,
      }),
      inject: [ConfigService],
    }),
    MongooseModule.forRootAsync({
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGODB_URI'),
        maxPoolSize: 5,
        serverSelectionTimeoutMS: 10000,
        autoIndex: true,
      }),
      inject: [ConfigService],
    }),
  ],
  exports: [TypeOrmModule, MongooseModule],
})
export class DatabaseModule {}
