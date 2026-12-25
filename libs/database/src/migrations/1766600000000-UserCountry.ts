import { MigrationInterface, QueryRunner } from 'typeorm';

/** Remembers each account's latest country, so background AI work follows the region rules too. */
export class UserCountry1766600000000 implements MigrationInterface {
  name = 'UserCountry1766600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "country" varchar(2)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "country"`);
  }
}
