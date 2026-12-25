import { MigrationInterface, QueryRunner } from 'typeorm';

/** Read-only MCP tokens. Only adds a table, so existing rows and older code are unaffected. */
export class McpTokens1766700000000 implements MigrationInterface {
  name = 'McpTokens1766700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "mcp_tokens" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "projectId" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
        "name" varchar(60) NOT NULL,
        "tokenHash" varchar(64) NOT NULL UNIQUE,
        "tokenPrefix" varchar(16) NOT NULL,
        "lastUsedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "idx_mcp_tokens_project" ON "mcp_tokens" ("projectId")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "mcp_tokens"`);
  }
}
