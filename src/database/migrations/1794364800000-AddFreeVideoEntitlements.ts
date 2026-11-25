import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFreeVideoEntitlements1794364800000 implements MigrationInterface {
  name = 'AddFreeVideoEntitlements1794364800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "rewarded_ad_sessions"
      ADD COLUMN IF NOT EXISTS "gateStage" varchar(32)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "free_video_entitlements" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "contextId" varchar(120) NOT NULL,
        "gateStage" varchar(32) NOT NULL,
        "sessionId" uuid NOT NULL,
        "grantedAt" timestamptz NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_free_video_entitlements" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS
      "IDX_free_video_entitlements_user_context_stage"
      ON "free_video_entitlements" ("userId", "contextId", "gateStage")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS
      "IDX_rewarded_ad_sessions_free_video_context"
      ON "rewarded_ad_sessions"
      ("userId", "contextId", "gateStage", "createdAt")
      WHERE "placement" = 'free_video'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_rewarded_ad_sessions_free_video_context"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_free_video_entitlements_user_context_stage"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "free_video_entitlements"`);
    await queryRunner.query(`
      ALTER TABLE "rewarded_ad_sessions"
      DROP COLUMN IF EXISTS "gateStage"
    `);
  }
}
