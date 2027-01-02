import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCilsResults1798761600000 implements MigrationInterface {
  name = 'AddCilsResults1798761600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "cils_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "settingKey" character varying(50) NOT NULL DEFAULT 'default',
        "resultDelayMinutes" integer NOT NULL DEFAULT 20,
        "updatedByAdminId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cils_settings" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cils_settings_key" UNIQUE ("settingKey")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_exams"
        ADD "gradeAt" TIMESTAMP WITH TIME ZONE,
        ADD "gradingAttempts" integer NOT NULL DEFAULT 0,
        ADD "resultAt" TIMESTAMP WITH TIME ZONE,
        ADD "publishedAt" TIMESTAMP WITH TIME ZONE,
        ADD "moduleScores" jsonb,
        ADD "totalScore" smallint,
        ADD "passed" boolean
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_exam_parts"
        ADD "feedback" text,
        ADD "voiceSessions" smallint NOT NULL DEFAULT 0,
        ADD "recordingFileId" uuid
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cils_exam_parts"
        DROP COLUMN "recordingFileId",
        DROP COLUMN "voiceSessions",
        DROP COLUMN "feedback"
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_exams"
        DROP COLUMN "passed",
        DROP COLUMN "totalScore",
        DROP COLUMN "moduleScores",
        DROP COLUMN "publishedAt",
        DROP COLUMN "resultAt",
        DROP COLUMN "gradingAttempts",
        DROP COLUMN "gradeAt"
    `);
    await queryRunner.query('DROP TABLE "cils_settings"');
  }
}
