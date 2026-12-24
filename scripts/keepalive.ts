import { connect } from 'amqplib';
import Redis from 'ioredis';
import mongoose from 'mongoose';
import { Client } from 'pg';

/**
 * Uses each free datastore once, so none is paused or deleted for inactivity.
 * Runs weekly from .github/workflows/keepalive.yml, or by hand with
 * `npm run keepalive`. Prints no connection details.
 */
const stamp = new Date().toISOString();

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Drivers put hosts and user names in their errors, so only the code is shown. */
function reason(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  if (error.message.endsWith('is not set')) return error.message;
  const code = (error as Error & { code?: unknown }).code;
  return typeof code === 'string' || typeof code === 'number'
    ? `${error.name} ${code}`
    : error.name;
}

async function postgres(): Promise<void> {
  const client = new Client({
    connectionString: env('DATABASE_URL'),
    connectionTimeoutMillis: 30_000,
  });
  await client.connect();
  try {
    await client.query('SELECT 1');
  } finally {
    await client.end();
  }
}

async function mongodb(): Promise<void> {
  const connection = await mongoose
    .createConnection(env('MONGODB_URI'), { serverSelectionTimeoutMS: 30_000 })
    .asPromise();
  try {
    await connection
      .collection<{ _id: string; at: string }>('keepalive')
      .updateOne({ _id: 'last' }, { $set: { at: stamp } }, { upsert: true });
  } finally {
    await connection.close();
  }
}

async function redis(): Promise<void> {
  const client = new Redis(env('REDIS_URL'), {
    lazyConnect: true,
    connectTimeout: 30_000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  let failure: Error | null = null;
  client.on('error', (error: Error) => (failure = error));
  try {
    await client.connect();
    await client.set('keepalive:last', stamp);
  } catch (error) {
    throw failure ?? error;
  } finally {
    client.disconnect();
  }
}

async function rabbitmq(): Promise<void> {
  const connection = await connect(env('RABBITMQ_URL'), { timeout: 30_000 });
  connection.on('error', () => undefined);
  try {
    // CloudAMQP counts published and consumed messages, not connections.
    const channel = await connection.createConfirmChannel();
    const { queue } = await channel.assertQueue('', { exclusive: true });
    channel.sendToQueue(queue, Buffer.from(stamp));
    await channel.waitForConfirms();
    if (!(await channel.get(queue, { noAck: true })))
      throw new Error('message did not come back');
  } finally {
    await connection.close();
  }
}

async function main(): Promise<void> {
  const checks = { postgres, mongodb, redis, rabbitmq };
  let failed = 0;
  for (const [name, check] of Object.entries(checks)) {
    const started = Date.now();
    try {
      await check();
      console.log(`ok    ${name} (${Date.now() - started} ms)`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL  ${name}: ${reason(error)}`);
    }
  }
  // A failing run makes GitHub email the owner, which is the point.
  process.exit(failed ? 1 : 0);
}

void main();
