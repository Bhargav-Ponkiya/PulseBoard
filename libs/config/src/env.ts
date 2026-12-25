import { z } from 'zod';

/**
 * Environment schemas for every service. `ConfigModule.forRoot({ validate })`
 * runs these at boot so a missing or malformed variable stops the service with
 * a readable list of problems instead of a stack trace at first use.
 */

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(fallback ? 'true' : 'false')
    .transform((v) => v === 'true' || v === '1');

const int = (fallback: number, min = 0) =>
  z.coerce.number().int().min(min).default(fallback);

const secret = (name: string, min: number) =>
  z
    .string({ error: `${name} is required` })
    .min(min, `${name} must be at least ${min} characters`);

const url = (name: string) =>
  z.string({ error: `${name} is required` }).url(`${name} must be a URL`);

export const baseEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().int().positive().optional(),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
  REDIS_URL: z
    .string()
    .regex(/^rediss?:\/\//, 'REDIS_URL must start with redis:// or rediss://'),
  RABBITMQ_URL: z
    .string()
    .regex(/^amqps?:\/\//, 'RABBITMQ_URL must start with amqp:// or amqps://'),
  RABBITMQ_PREFETCH: int(10, 1),
  /** Project that receives PulseBoard's own error logs (dogfooding). Optional. */
  SELF_PROJECT_ID: z.string().uuid().optional(),
});

const databases = z.object({
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgres:// URL'),
  MONGODB_URI: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must be a mongodb:// URL'),
  DB_POOL_SIZE: int(5, 1),
});

const ai = z.object({
  /** 'mock' produces deterministic reports and vectors without calling a model (tests, CI). */
  AI_PROVIDER: z.enum(['gemini', 'mock']).default('gemini'),
  GEMINI_API_KEY: z.string().optional(),
  /** Comma-separated fallback chain for root-cause reports. Aliases survive model retirements. */
  // Lite first: it answers in about a second and has the larger free quota; Flash is the fallback.
  GEMINI_RCA_MODELS: z
    .string()
    .default('gemini-flash-lite-latest,gemini-flash-latest'),
  /** Pinned on purpose: stored vectors are only comparable within one embedding model. */
  GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-2'),
  GEMINI_TIMEOUT_MS: int(25000, 1000),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
  AI_RCA_DAILY_LIMIT: int(60, 0),
  AI_EMBED_DAILY_LIMIT: int(800, 0),
  /** Keeps AI off where Gemini's free tier may not be used. Only a paid plan or local development may turn it off. */
  REGION_GATE: bool(true),
  /** Separate, lower cap for RCAs triggered from the public demo. */
  AI_DEMO_RCA_DAILY_LIMIT: int(40, 0),
});

export const gatewayEnv = baseEnv
  .extend(databases.shape)
  .extend(ai.shape)
  .extend({
    JWT_SECRET: secret('JWT_SECRET', 32),
    JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET', 32),
    JWT_ACCESS_EXPIRY: z.string().default('15m'),
    JWT_REFRESH_EXPIRY: z.string().default('7d'),
    ENCRYPTION_KEY: secret('ENCRYPTION_KEY', 32),
    INTERNAL_SECRET: secret('INTERNAL_SECRET', 16),
    /** Comma-separated list of allowed browser origins. */
    FRONTEND_URL: z.string().min(1),
    /** Public base URL of the API, shown in webhook and ingest instructions. */
    PUBLIC_API_URL: url('PUBLIC_API_URL').default('http://localhost:3001'),
    RUN_MIGRATIONS: bool(true),
    DEMO_ENABLED: bool(true),
    DEMO_SIMULATIONS_PER_IP_PER_HOUR: int(4, 1),
    DEMO_SIMULATIONS_PER_HOUR: int(30, 1),
    /** In the single-process demo runtime: forward /ingest/* to the ingestor. */
    INGEST_PROXY_TARGET: z.string().url().optional(),
    /** Comma-separated `name=url` pairs used by /status to report internal services. */
    SERVICE_HEALTH_URLS: z.string().default(''),
    COOKIE_SECURE: bool(false),
    ALLOW_PRIVATE_MONITOR_TARGETS: bool(false),
    TRUST_PROXY: bool(false),
    /** Shared with the website's proxy, so it can vouch for the visitor's IP and country. */
    PROXY_SECRET: z.string().min(16).optional(),
  });
export type GatewayEnv = z.infer<typeof gatewayEnv>;

export const pollerEnv = baseEnv.extend({
  API_GATEWAY_URL: url('API_GATEWAY_URL'),
  INTERNAL_SECRET: secret('INTERNAL_SECRET', 16),
  /** Block monitors that resolve to private/loopback addresses (SSRF guard). */
  ALLOW_PRIVATE_MONITOR_TARGETS: bool(false),
});
export type PollerEnv = z.infer<typeof pollerEnv>;

export const ingestorEnv = baseEnv
  .extend(databases.shape)
  .extend(ai.shape)
  .extend({
    INGEST_RATE_PER_MINUTE: int(600, 1),
    /** Ingest requests (each up to 100 lines) per project per day. */
    INGEST_DAILY_REQUESTS_PER_PROJECT: int(2000, 1),
    INGEST_CORS_ORIGINS: z.string().default('*'),
    INCIDENT_QUIET_MINUTES: int(10, 1),
  });
export type IngestorEnv = z.infer<typeof ingestorEnv>;

export const alertEnv = baseEnv
  .extend(databases.shape)
  .extend(ai.shape)
  .extend({
    ENCRYPTION_KEY: secret('ENCRYPTION_KEY', 32),
    GITHUB_TOKEN: z.string().optional(),
    FRONTEND_URL: z.string().min(1),
    INCIDENT_QUIET_MINUTES: int(10, 1),
  });
export type AlertEnv = z.infer<typeof alertEnv>;

/**
 * Returns a `validate` function for `ConfigModule.forRoot`. On failure it throws
 * one error listing every invalid variable by name (never by value).
 */
export function validateEnv<S extends z.ZodType<Record<string, unknown>>>(
  schema: S,
  serviceName: string,
): (config: Record<string, unknown>) => z.infer<S> {
  return (raw) => {
    // Render tells a service its own public address, so nobody has to.
    const config =
      !raw.PUBLIC_API_URL && raw.RENDER_EXTERNAL_URL
        ? { ...raw, PUBLIC_API_URL: raw.RENDER_EXTERNAL_URL }
        : raw;
    const parsed = schema.safeParse(config);
    if (parsed.success) return parsed.data;
    const problems = parsed.error.issues
      .map(
        (issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`,
      )
      .join('\n');
    throw new Error(
      `[${serviceName}] Invalid environment configuration:\n${problems}`,
    );
  };
}

/** Splits a comma-separated env value into trimmed, non-empty entries. */
export function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
