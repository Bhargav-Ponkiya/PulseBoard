import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Moves the schema to v2. Written to work both on a database created by the
 * initial migration and on one that was shaped by `synchronize` (the previous
 * production setup), so every statement is guarded with IF [NOT] EXISTS.
 *
 * - users/projects/monitors/alert_channels are altered in place (rows kept);
 * - plaintext project API keys are replaced by their SHA-256 hash + a prefix;
 * - enum columns become varchar (simpler, no ALTER TYPE on future changes);
 * - incidents is rebuilt (the v1 shape cannot be migrated meaningfully);
 * - incident_events (timeline) and commits are added.
 */
export class PulseboardV21765500000000 implements MigrationInterface {
  name = 'PulseboardV21765500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

    // users
    await q.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isActive" boolean NOT NULL DEFAULT true`,
    );
    await q.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isDemo" boolean NOT NULL DEFAULT false`,
    );

    // projects: hash-only API keys
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "apiKeyHash" varchar(64)`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "apiKeyPrefix" varchar(16)`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "apiKeyCreatedAt" timestamptz`,
    );
    await q.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'projects' AND column_name = 'apiKey') THEN
          UPDATE "projects"
             SET "apiKeyHash" = COALESCE("apiKeyHash", encode(digest("apiKey", 'sha256'), 'hex')),
                 "apiKeyPrefix" = COALESCE("apiKeyPrefix", left("apiKey", 12)),
                 "apiKeyCreatedAt" = COALESCE("apiKeyCreatedAt", "createdAt");
          ALTER TABLE "projects" DROP COLUMN "apiKey";
        END IF;
      END $$;
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_projects_api_key_hash" ON "projects" ("apiKeyHash")`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "githubWebhookSecret" text`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "lastPushAt" timestamptz`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "alertErrorThreshold" integer NOT NULL DEFAULT 5`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "alertWindowSeconds" integer NOT NULL DEFAULT 60`,
    );
    await q.query(
      `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "isDemo" boolean NOT NULL DEFAULT false`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "idx_projects_user" ON "projects" ("userId")`,
    );

    // monitors
    await q.query(
      `ALTER TABLE "monitors" ADD COLUMN IF NOT EXISTS "service" varchar(100) NOT NULL DEFAULT 'default'`,
    );
    await q.query(
      `ALTER TABLE "monitors" ADD COLUMN IF NOT EXISTS "lastLatencyMs" integer`,
    );
    await q.query(`ALTER TABLE "monitors" ALTER COLUMN "type" DROP DEFAULT`);
    await q.query(
      `ALTER TABLE "monitors" ALTER COLUMN "type" TYPE varchar(16) USING "type"::text`,
    );
    await q.query(
      `ALTER TABLE "monitors" ALTER COLUMN "type" SET DEFAULT 'http'`,
    );
    await q.query(
      `ALTER TABLE "monitors" ALTER COLUMN "currentStatus" DROP DEFAULT`,
    );
    await q.query(
      `ALTER TABLE "monitors" ALTER COLUMN "currentStatus" TYPE varchar(16) USING "currentStatus"::text`,
    );
    await q.query(
      `ALTER TABLE "monitors" ALTER COLUMN "currentStatus" SET DEFAULT 'PENDING'`,
    );
    await q.query(
      `ALTER TABLE "monitors" ALTER COLUMN "intervalSeconds" SET DEFAULT 300`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "idx_monitors_project_active" ON "monitors" ("projectId", "isActive")`,
    );

    // alert_channels
    await q.query(
      `ALTER TABLE "alert_channels" ALTER COLUMN "type" TYPE varchar(16) USING "type"::text`,
    );
    await q.query(
      `ALTER TABLE "alert_channels" ADD COLUMN IF NOT EXISTS "lastDeliveryAt" timestamptz`,
    );
    await q.query(
      `ALTER TABLE "alert_channels" ADD COLUMN IF NOT EXISTS "lastDeliveryStatus" integer`,
    );
    await q.query(
      `ALTER TABLE "alert_channels" ADD COLUMN IF NOT EXISTS "lastDeliveryError" varchar(300)`,
    );

    // incidents: rebuilt
    await q.query(`DROP TABLE IF EXISTS "incidents" CASCADE`);
    for (const type of [
      'monitors_type_enum',
      'monitors_current_status_enum',
      'monitors_currentstatus_enum',
      'incidents_status_enum',
      'incidents_severity_enum',
      'alert_channels_type_enum',
    ]) {
      await q.query(`DROP TYPE IF EXISTS "public"."${type}"`);
    }
    await q.query(`
      CREATE TABLE "incidents" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "projectId" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
        "monitorId" uuid,
        "service" varchar(100) NOT NULL,
        "title" varchar(200) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'open',
        "severity" varchar(16) NOT NULL DEFAULT 'major',
        "source" varchar(16) NOT NULL,
        "triggerEventId" uuid NOT NULL,
        "correlationId" varchar(128),
        "startedAt" timestamptz NOT NULL,
        "acknowledgedAt" timestamptz,
        "resolvedAt" timestamptz,
        "resolvedReason" varchar(32),
        "suppressedCount" integer NOT NULL DEFAULT 0,
        "errorCount" integer NOT NULL DEFAULT 0,
        "topFingerprint" varchar(64),
        "evidence" jsonb NOT NULL DEFAULT '[]',
        "suspectCommits" jsonb NOT NULL DEFAULT '[]',
        "similarIncidents" jsonb NOT NULL DEFAULT '[]',
        "rcaStatus" varchar(16) NOT NULL DEFAULT 'pending',
        "rca" jsonb,
        "rcaModel" varchar(80),
        "rcaError" varchar(300),
        "rcaLatencyMs" integer,
        "rcaGeneratedAt" timestamptz,
        "notifiedAt" timestamptz,
        CONSTRAINT "pk_incidents" PRIMARY KEY ("id"),
        CONSTRAINT "uq_incidents_trigger_event" UNIQUE ("triggerEventId")
      )
    `);
    await q.query(
      `CREATE INDEX "idx_incidents_project_started" ON "incidents" ("projectId", "startedAt")`,
    );
    // At most one unresolved incident per project + service: the database, not
    // timing, guarantees that a burst of alerts opens exactly one incident.
    await q.query(
      `CREATE UNIQUE INDEX "uq_incidents_one_active" ON "incidents" ("projectId", "service") WHERE "status" <> 'resolved'`,
    );

    await q.query(`
      CREATE TABLE IF NOT EXISTS "incident_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "incidentId" uuid NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
        "type" varchar(32) NOT NULL,
        "message" varchar(500) NOT NULL,
        "actor" varchar(100) NOT NULL DEFAULT 'system',
        "data" jsonb NOT NULL DEFAULT '{}',
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_incident_events" PRIMARY KEY ("id")
      )
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "idx_incident_events_incident" ON "incident_events" ("incidentId", "createdAt")`,
    );

    await q.query(`
      CREATE TABLE IF NOT EXISTS "commits" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "projectId" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
        "sha" varchar(40) NOT NULL,
        "message" varchar(1000) NOT NULL,
        "author" varchar(200) NOT NULL,
        "authorAvatarUrl" varchar(500),
        "url" varchar(500),
        "branch" varchar(200),
        "committedAt" timestamptz NOT NULL,
        "files" jsonb NOT NULL DEFAULT '[]',
        "additions" integer NOT NULL DEFAULT 0,
        "deletions" integer NOT NULL DEFAULT 0,
        "source" varchar(16) NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_commits" PRIMARY KEY ("id")
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_commits_project_sha" ON "commits" ("projectId", "sha")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "idx_commits_project_time" ON "commits" ("projectId", "committedAt")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "commits"`);
    await q.query(`DROP TABLE IF EXISTS "incident_events"`);
    await q.query(`DROP TABLE IF EXISTS "incidents"`);
  }
}
