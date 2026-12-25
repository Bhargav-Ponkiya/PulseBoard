import { ChildProcess, execFileSync, spawn } from 'child_process';
import { connect } from 'amqplib';
import { existsSync } from 'fs';
import Redis from 'ioredis';
import { join } from 'path';
import { Client } from 'pg';
import { setTimeout as sleep } from 'timers/promises';

/**
 * Black-box harness: runs the built single-process runtime as a real child
 * process against Dockerised Postgres, MongoDB, Redis and RabbitMQ, so tests
 * can also kill it. Everything lives in its own database / vhost / Redis index
 * and is wiped before each run; only localhost is ever accepted.
 */
const env = (name: string, fallback: string): string =>
  process.env[name] ?? fallback;

export const urls = {
  postgresAdmin: env(
    'TEST_POSTGRES_URL',
    'postgresql://postgres:postgres@localhost:5432/postgres',
  ),
  mongo: env('TEST_MONGODB_URL', 'mongodb://localhost:27017'),
  redis: env('TEST_REDIS_URL', 'redis://localhost:6379/9'),
  rabbit: env('TEST_RABBITMQ_URL', 'amqp://guest:guest@localhost:5672'),
  rabbitApi: env('TEST_RABBITMQ_API', 'http://guest:guest@localhost:15672'),
};
const DB = 'pulseboard_test';
const PROXY_SECRET = 'integration-test-proxy-secret';
const PORT = Number(env('TEST_PORT', '3205'));
export const API = `http://127.0.0.1:${PORT}`;
const RUNTIME = join(__dirname, '../../dist/apps/runtime/main.js');

for (const [name, value] of Object.entries(urls)) {
  if (!['localhost', '127.0.0.1'].includes(new URL(value).hostname))
    throw new Error(`${name} must point at localhost: these tests wipe data`);
}

const withPath = (base: string, path: string): string => {
  const url = new URL(base);
  url.pathname = `/${path}`;
  return url.toString();
};
export const databaseUrl = withPath(urls.postgresAdmin, DB);
export const amqpUrl = withPath(urls.rabbit, DB);

const DROP_MONGO = `(async () => {
  const { mongo } = require('mongoose');
  const [url, db] = process.argv.slice(1);
  const client = await mongo.MongoClient.connect(url, { directConnection: true });
  await client.db(db).dropDatabase();
  await client.close();
})().catch((e) => { console.error(e.message); process.exit(1); });`;

async function rabbitApi(method: string, path: string): Promise<void> {
  const url = new URL(urls.rabbitApi);
  const auth = Buffer.from(`${url.username}:${url.password}`).toString(
    'base64',
  );
  const response = await fetch(`${url.origin}/api/${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!response.ok && !(method === 'DELETE' && response.status === 404))
    throw new Error(`RabbitMQ API ${method} ${path}: ${response.status}`);
}

/** Recreates every test datastore from empty. */
export async function resetInfrastructure(): Promise<void> {
  const pg = new Client({ connectionString: urls.postgresAdmin });
  await pg.connect();
  await pg.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await pg.query(`CREATE DATABASE ${DB}`);
  await pg.end();

  // The driver's handshake breaks inside Jest's VM context, so use plain Node.
  execFileSync(process.execPath, ['-e', DROP_MONGO, urls.mongo, DB], {
    cwd: join(__dirname, '../..'),
  });

  const redis = new Redis(urls.redis);
  await redis.flushdb();
  await redis.quit();

  await rabbitApi('DELETE', `vhosts/${DB}`);
  await rabbitApi('PUT', `vhosts/${DB}`);
}

/** Headers the website's proxy adds for a visitor from this country. */
export const visitorFrom = (country: string): Record<string, string> => ({
  'x-proxy-secret': PROXY_SECRET,
  'x-visitor-country': country,
});

export class Runtime {
  private child: ChildProcess | null = null;
  output = '';

  constructor(private readonly extraEnv: Record<string, string> = {}) {}

  /** Starts the runtime and waits until all four services report ready. */
  async start(): Promise<number> {
    if (!existsSync(RUNTIME))
      throw new Error('Build first: npm run build:runtime');
    const started = Date.now();
    const mongoUrl = new URL(withPath(urls.mongo, DB));
    mongoUrl.searchParams.set('directConnection', 'true');
    const child = spawn(process.execPath, [RUNTIME], {
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'test',
        LOG_LEVEL: 'warn',
        PORT: String(PORT),
        INGESTOR_INTERNAL_PORT: '3203',
        ALERT_INTERNAL_PORT: '3204',
        POLLER_INTERNAL_PORT: '3202',
        DATABASE_URL: databaseUrl,
        MONGODB_URI: mongoUrl.toString(),
        REDIS_URL: urls.redis,
        RABBITMQ_URL: amqpUrl,
        JWT_SECRET: 'integration-test-jwt-secret-0123456789',
        JWT_REFRESH_SECRET: 'integration-test-refresh-secret-012345',
        ENCRYPTION_KEY: 'integration-test-encryption-key-012345',
        INTERNAL_SECRET: 'integration-test-internal',
        FRONTEND_URL: 'http://localhost:3000',
        PUBLIC_API_URL: API,
        API_GATEWAY_URL: API,
        INGEST_PROXY_TARGET: 'http://127.0.0.1:3203',
        SERVICE_HEALTH_URLS:
          'ingestor-service=http://127.0.0.1:3203,alert-service=http://127.0.0.1:3204,poller-service=http://127.0.0.1:3202',
        AI_PROVIDER: 'mock',
        PROXY_SECRET,
        DEMO_ENABLED: 'false',
        ALLOW_PRIVATE_MONITOR_TARGETS: 'true',
        ...this.extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    const collect = (chunk: Buffer): void => {
      this.output = (this.output + chunk.toString()).slice(-20000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    await waitFor('runtime ready', async () => {
      if (child.exitCode !== null)
        throw new Fatal(`runtime exited:\n${this.output}`);
      const status = await http<{ services: Array<{ status: string }> }>(
        'GET',
        '/status',
      );
      return status.body.services.every((s) => s.status === 'ok');
    });
    return Date.now() - started;
  }

  /** Stops the process and returns its exit code: SIGKILL simulates a crash, SIGTERM a deploy. */
  async stop(
    signal: 'SIGKILL' | 'SIGTERM' = 'SIGTERM',
  ): Promise<number | null> {
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return child?.exitCode ?? null;
    const exited = new Promise<number | null>((resolve) =>
      child.once('exit', resolve),
    );
    child.kill(signal);
    return exited;
  }
}

class Fatal extends Error {}

/** Polls until the check returns a truthy value. */
export async function waitFor<T>(
  what: string,
  check: () => Promise<T | false | null | undefined>,
  timeoutMs = 45000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      if (error instanceof Fatal) throw error;
      last = error;
    }
    await sleep(200);
  }
  throw new Error(
    `Timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`,
  );
}

export interface HttpResult<T> {
  status: number;
  body: T;
  error: { code: string; message: string } | null;
}

/** JSON request against the public API; unwraps the response envelope. */
export async function http<T>(
  method: string,
  path: string,
  options: {
    token?: string;
    body?: unknown;
    raw?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<HttpResult<T>> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
    body:
      options.raw ?? (options.body ? JSON.stringify(options.body) : undefined),
    signal: AbortSignal.timeout(10000),
  });
  const json = (await response.json().catch(() => ({}))) as {
    data?: T;
    error?: { code: string; message: string };
  };
  return {
    status: response.status,
    body: json.data as T,
    error: json.error ?? null,
  };
}

export interface Workspace {
  token: string;
  projectId: string;
  apiKey: string;
}

/** Registers a user and creates a project with threshold 5 errors / 60 s. */
export async function createWorkspace(
  name: string,
  headers: Record<string, string> = visitorFrom('IN'),
): Promise<Workspace> {
  const user = await http<{ accessToken: string }>('POST', '/auth/register', {
    headers,
    body: {
      email: `${name}@example.test`,
      password: 'integration-pass-1',
      name,
    },
  });
  if (!user.body?.accessToken)
    throw new Error(`register: ${user.status} ${user.error?.message}`);
  const token = user.body.accessToken;
  const created = await http<{
    project: { id: string };
    apiKey: { value: string };
  }>('POST', '/projects', { token, body: { name: `${name} shop` } });
  if (!created.body?.project)
    throw new Error(`project: ${created.status} ${created.error?.message}`);
  return {
    token,
    projectId: created.body.project.id,
    apiKey: created.body.apiKey.value,
  };
}

/** Sends error logs through the public ingest API. */
export function sendErrors(
  ws: Workspace,
  service: string,
  messages: string[],
  stack?: string,
): Promise<HttpResult<{ accepted: number }>> {
  return http('POST', '/ingest/logs', {
    headers: { 'X-API-Key': ws.apiKey },
    body: {
      logs: messages.map((message) => ({
        level: 'error',
        service,
        message,
        ...(stack ? { metadata: { stack } } : {}),
      })),
    },
  });
}

export interface IncidentView {
  id: string;
  service: string;
  status: string;
  errorCount: number;
  suppressedCount: number;
  rcaStatus: string;
  rcaConfidence: string | null;
  topSuspect: { sha: string } | null;
}

export async function listIncidents(ws: Workspace): Promise<IncidentView[]> {
  const result = await http<{ items: IncidentView[] }>(
    'GET',
    `/projects/${ws.projectId}/incidents?status=all`,
    { token: ws.token },
  );
  if (result.status !== 200) throw new Error(`incidents: ${result.status}`);
  return result.body.items;
}

/** Publishes a raw message straight to the bus, as a faulty or repeated producer would. */
export async function publishRaw(
  exchange: string,
  key: string,
  bodies: unknown[],
): Promise<void> {
  const connection = await connect(amqpUrl);
  const channel = await connection.createConfirmChannel();
  for (const body of bodies)
    channel.publish(exchange, key, Buffer.from(JSON.stringify(body)), {
      persistent: true,
      contentType: 'application/json',
    });
  await channel.waitForConfirms();
  await connection.close();
}

/** Messages currently waiting in a queue. */
export async function queueDepth(queue: string): Promise<number> {
  const connection = await connect(amqpUrl);
  const channel = await connection.createChannel();
  const { messageCount } = await channel.checkQueue(queue);
  await connection.close();
  return messageCount;
}
