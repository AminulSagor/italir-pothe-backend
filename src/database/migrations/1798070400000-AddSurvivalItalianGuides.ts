import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSurvivalItalianGuides1798070400000 implements MigrationInterface {
  name = 'AddSurvivalItalianGuides1798070400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "survival_situations"
        ADD COLUMN "videoTitle" character varying(160),
        ADD COLUMN "videoTitleBn" character varying(160),
        ADD COLUMN "description" character varying(500),
        ADD COLUMN "videoFileId" uuid,
        ADD COLUMN "isMainGuide" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_survival_situations_video" ON "survival_situations" ("videoFileId")',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_survival_situations_main_guide" ON "survival_situations" ("isMainGuide") WHERE "isMainGuide" = true',
    );
    await queryRunner.query(`
      CREATE TABLE "survival_sentences" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "situationId" uuid NOT NULL,
        "italianSentence" character varying(300) NOT NULL,
        "bengaliTranslation" character varying(300) NOT NULL,
        "sortOrder" integer NOT NULL DEFAULT 0,
        "createdByAdminId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_survival_sentences" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_survival_sentences_situation" ON "survival_sentences" ("situationId")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "survival_sentences"');
    // Without its flag the guide would show up as an ordinary situation.
    await queryRunner.query(
      'DELETE FROM "survival_situations" WHERE "isMainGuide" = true',
    );
    await queryRunner.query('DROP INDEX "UQ_survival_situations_main_guide"');
    await queryRunner.query('DROP INDEX "IDX_survival_situations_video"');
    await queryRunner.query(`
      ALTER TABLE "survival_situations"
        DROP COLUMN "isMainGuide",
        DROP COLUMN "videoFileId",
        DROP COLUMN "description",
        DROP COLUMN "videoTitleBn",
        DROP COLUMN "videoTitle"
    `);
  }
}
