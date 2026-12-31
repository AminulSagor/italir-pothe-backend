import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCefrTest1798329600000 implements MigrationInterface {
  name = 'CreateCefrTest1798329600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "cefr_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "settingKey" character varying(50) NOT NULL DEFAULT 'default',
        "freeTestsEnabled" boolean NOT NULL DEFAULT true,
        "freeTestLimit" integer NOT NULL DEFAULT 3,
        "roundOnePassMark" integer NOT NULL DEFAULT 6,
        "roundTwoPassMark" integer NOT NULL DEFAULT 5,
        "sameLevelPassMark" integer NOT NULL DEFAULT 10,
        "questionBankTarget" integer NOT NULL DEFAULT 10000,
        "minimumQuestionsPerLevel" integer NOT NULL DEFAULT 400,
        "newQuestionsPerTest" integer NOT NULL DEFAULT 10,
        "creditSalesEnabled" boolean NOT NULL DEFAULT true,
        "baseCreditPriceEur" numeric(10,2) NOT NULL DEFAULT 4.5,
        "maxDiscountPercentage" integer NOT NULL DEFAULT 75,
        "minCreditsPerPack" integer NOT NULL DEFAULT 1,
        "maxCreditsPerPack" integer NOT NULL DEFAULT 500,
        "updatedByAdminId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_settings" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cefr_settings_key" UNIQUE ("settingKey")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "cefr_user_states" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "testsTaken" integer NOT NULL DEFAULT 0,
        "speakingLevel" character varying(8),
        "vocabularyLevel" character varying(8),
        "grammarLevel" character varying(8),
        "finalLevel" character varying(8),
        "summary" text,
        "strengths" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "focusAreas" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "lastCompletedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_user_states" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cefr_user_states_user" UNIQUE ("userId")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "cefr_questions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "level" character varying(2) NOT NULL,
        "questionType" smallint NOT NULL,
        "skill" character varying(20) NOT NULL,
        "content" jsonb NOT NULL,
        "answer" jsonb NOT NULL,
        "contentHash" character varying(64) NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'active',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_questions" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cefr_questions_content_hash" UNIQUE ("contentHash"),
        CONSTRAINT "CHK_cefr_questions_type" CHECK ("questionType" BETWEEN 1 AND 30)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cefr_questions_pick" ON "cefr_questions" ("level", "questionType", "status")',
    );
    await queryRunner.query(`
      CREATE TABLE "cefr_speaking_questions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "step" smallint NOT NULL,
        "question" text NOT NULL,
        "followUp" text,
        "isActive" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_speaking_questions" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cefr_speaking_questions_step" CHECK ("step" BETWEEN 1 AND 7)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cefr_speaking_questions_step" ON "cefr_speaking_questions" ("step", "isActive")',
    );
    await queryRunner.query(`
      CREATE TABLE "cefr_tests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'in_progress',
        "chargeSource" character varying(20) NOT NULL,
        "creditGrantId" uuid,
        "voiceSessionsStarted" integer NOT NULL DEFAULT 0,
        "speakingLevel" character varying(2),
        "vocabularyLevel" character varying(2),
        "grammarLevel" character varying(2),
        "finalLevel" character varying(2),
        "speakingScore" jsonb,
        "feedback" jsonb,
        "completedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_tests" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cefr_tests_user_created" ON "cefr_tests" ("userId", "createdAt")',
    );
    await queryRunner.query(`
      CREATE TABLE "cefr_test_answers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "testId" uuid NOT NULL,
        "questionId" uuid NOT NULL,
        "position" smallint NOT NULL,
        "round" smallint NOT NULL,
        "response" jsonb,
        "isCorrect" boolean,
        "answeredAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_test_answers" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cefr_test_answers_position" UNIQUE ("testId", "position"),
        CONSTRAINT "UQ_cefr_test_answers_question" UNIQUE ("testId", "questionId"),
        CONSTRAINT "CHK_cefr_test_answers_position" CHECK ("position" BETWEEN 1 AND 30),
        CONSTRAINT "CHK_cefr_test_answers_round" CHECK ("round" IN (1, 2)),
        CONSTRAINT "FK_cefr_test_answers_test" FOREIGN KEY ("testId") REFERENCES "cefr_tests"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_cefr_test_answers_question" FOREIGN KEY ("questionId") REFERENCES "cefr_questions"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cefr_test_answers_question" ON "cefr_test_answers" ("questionId")',
    );

    await queryRunner.query(`
      CREATE TABLE "cefr_credit_grants" (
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
        CONSTRAINT "PK_cefr_credit_grants" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cefr_credit_grants_order" UNIQUE ("orderId"),
        CONSTRAINT "CHK_cefr_credit_grants_remaining" CHECK ("remainingCredits" >= 0)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cefr_credit_grants_user" ON "cefr_credit_grants" ("userId")',
    );
    await queryRunner.query(`
      CREATE TABLE "cefr_credit_packs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "packageId" uuid NOT NULL,
        "credits" integer NOT NULL,
        "discountPercentage" numeric(5,2) NOT NULL DEFAULT 0,
        "enabled" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cefr_credit_packs" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cefr_credit_packs_package" UNIQUE ("packageId")
      )
    `);

    // CEFR credits are sold through the existing package store.
    await queryRunner.query(`
      DO $$ DECLARE enum_name text; BEGIN
        FOR enum_name IN
          SELECT t.typname FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          GROUP BY t.typname
          HAVING bool_or(e.enumlabel = 'ai_bundle') AND bool_or(e.enumlabel = 'cv_credit')
        LOOP
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS ''cefr_credit''', enum_name);
        END LOOP;
      END $$
    `);
    await queryRunner.query(
      'ALTER TABLE "store_package_entitlements" ADD COLUMN "cefrCreditCount" integer',
    );
    await queryRunner.query(
      'ALTER TABLE "store_order_package_snapshots" ADD COLUMN "cefrCreditCount" integer',
    );

    // Keep the limit that is live today; from now on the database owns it.
    const envLimit = Number(process.env.AI_TUTOR_LEVEL_TEST_MAX_ATTEMPTS ?? 3);
    const freeTestLimit =
      Number.isInteger(envLimit) && envLimit > 0 ? envLimit : 3;
    await queryRunner.query(
      'INSERT INTO "cefr_settings" ("settingKey", "freeTestLimit") VALUES ($1, $2)',
      ['default', freeTestLimit],
    );

    // Copy only. The AI Tutor still reads its own table.
    if (await queryRunner.hasTable('ai_tutor_learner_profiles')) {
      await queryRunner.query(`
        INSERT INTO "cefr_user_states" (
          "userId", "testsTaken", "speakingLevel", "vocabularyLevel",
          "grammarLevel", "finalLevel", "summary", "strengths", "focusAreas",
          "lastCompletedAt"
        )
        SELECT
          "userId", "attemptCount", "speakingLevel", "vocabularyLevel",
          "grammarLevel", "finalLevel", "summary", "strengths", "focusAreas",
          "completedAt"
        FROM "ai_tutor_learner_profiles"
      `);
    }
  }

  /** The added enum value stays, because PostgreSQL cannot remove one. */
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "store_order_package_snapshots" DROP COLUMN "cefrCreditCount"',
    );
    await queryRunner.query(
      'ALTER TABLE "store_package_entitlements" DROP COLUMN "cefrCreditCount"',
    );
    await queryRunner.query('DROP TABLE "cefr_credit_packs"');
    await queryRunner.query('DROP TABLE "cefr_credit_grants"');
    await queryRunner.query('DROP TABLE "cefr_test_answers"');
    await queryRunner.query('DROP TABLE "cefr_tests"');
    await queryRunner.query('DROP TABLE "cefr_speaking_questions"');
    await queryRunner.query('DROP TABLE "cefr_questions"');
    await queryRunner.query('DROP TABLE "cefr_user_states"');
    await queryRunner.query('DROP TABLE "cefr_settings"');
  }
}
