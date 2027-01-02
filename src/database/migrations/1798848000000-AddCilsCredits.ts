import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCilsCredits1798848000000 implements MigrationInterface {
  name = 'AddCilsCredits1798848000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cils_settings"
        ADD "freeTestsEnabled" boolean NOT NULL DEFAULT true,
        ADD "freeTestLimit" integer NOT NULL DEFAULT 1,
        ADD "creditSalesEnabled" boolean NOT NULL DEFAULT true,
        ADD "baseCreditPriceEur" numeric(10,2) NOT NULL DEFAULT 12,
        ADD "maxDiscountPercentage" integer NOT NULL DEFAULT 60,
        ADD "minCreditsPerPack" integer NOT NULL DEFAULT 1,
        ADD "maxCreditsPerPack" integer NOT NULL DEFAULT 200
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_exams"
        ADD "chargeSource" character varying(10),
        ADD "creditGrantId" uuid,
        ADD "creditReturnedAt" TIMESTAMP WITH TIME ZONE
    `);
    await queryRunner.query(
      'ALTER TABLE "cils_exam_parts" ADD "examinerFailed" boolean NOT NULL DEFAULT false',
    );
    await queryRunner.query(`
      CREATE TABLE "cils_credit_grants" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "orderId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "totalCredits" integer NOT NULL,
        "remainingCredits" integer NOT NULL,
        "revokedCredits" integer NOT NULL DEFAULT 0,
        "revokedAt" TIMESTAMP WITH TIME ZONE,
        "refundHold" boolean NOT NULL DEFAULT false,
        "refundRequestedAt" TIMESTAMP WITH TIME ZONE,
        "refundRequestReason" character varying(500),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cils_credit_grants" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cils_credit_grants_order" UNIQUE ("orderId"),
        CONSTRAINT "CHK_cils_credit_grants_remaining" CHECK ("remainingCredits" >= 0)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cils_credit_grants_user" ON "cils_credit_grants" ("userId")',
    );
    await queryRunner.query(`
      CREATE TABLE "cils_credit_packs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "packageId" uuid NOT NULL,
        "credits" integer NOT NULL,
        "discountPercentage" numeric(5,2) NOT NULL DEFAULT 0,
        "enabled" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cils_credit_packs" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cils_credit_packs_package" UNIQUE ("packageId")
      )
    `);

    // CILS credits are sold through the existing package store.
    await queryRunner.query(`
      DO $$ DECLARE enum_name text; BEGIN
        FOR enum_name IN
          SELECT t.typname FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          GROUP BY t.typname
          HAVING bool_or(e.enumlabel = 'ai_bundle') AND bool_or(e.enumlabel = 'cv_credit')
        LOOP
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS ''cils_credit''', enum_name);
        END LOOP;
      END $$
    `);
    await queryRunner.query(
      'ALTER TABLE "store_package_entitlements" ADD COLUMN "cilsCreditCount" integer',
    );
    await queryRunner.query(
      'ALTER TABLE "store_order_package_snapshots" ADD COLUMN "cilsCreditCount" integer',
    );
  }

  /** The added enum value stays, because PostgreSQL cannot remove one. */
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "store_order_package_snapshots" DROP COLUMN "cilsCreditCount"',
    );
    await queryRunner.query(
      'ALTER TABLE "store_package_entitlements" DROP COLUMN "cilsCreditCount"',
    );
    await queryRunner.query('DROP TABLE "cils_credit_packs"');
    await queryRunner.query('DROP TABLE "cils_credit_grants"');
    await queryRunner.query(
      'ALTER TABLE "cils_exam_parts" DROP COLUMN "examinerFailed"',
    );
    await queryRunner.query(`
      ALTER TABLE "cils_exams"
        DROP COLUMN "creditReturnedAt",
        DROP COLUMN "creditGrantId",
        DROP COLUMN "chargeSource"
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_settings"
        DROP COLUMN "maxCreditsPerPack",
        DROP COLUMN "minCreditsPerPack",
        DROP COLUMN "maxDiscountPercentage",
        DROP COLUMN "baseCreditPriceEur",
        DROP COLUMN "creditSalesEnabled",
        DROP COLUMN "freeTestLimit",
        DROP COLUMN "freeTestsEnabled"
    `);
  }
}
