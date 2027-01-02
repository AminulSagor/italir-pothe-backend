import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCilsAdminMarks1798934400000 implements MigrationInterface {
  name = 'AddCilsAdminMarks1798934400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cils_exams"
        ADD "draftMarks" jsonb,
        ADD "hasAdminMarks" boolean NOT NULL DEFAULT false,
        ADD "adminNote" character varying(500),
        ADD "reviewedAt" TIMESTAMP WITH TIME ZONE,
        ADD "reviewedByAdminId" uuid
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_exam_parts"
        ADD "adminScore" double precision,
        ADD CONSTRAINT "CHK_cils_exam_parts_admin_score" CHECK ("adminScore" BETWEEN 0 AND 6)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cils_exam_parts"
        DROP CONSTRAINT "CHK_cils_exam_parts_admin_score",
        DROP COLUMN "adminScore"
    `);
    await queryRunner.query(`
      ALTER TABLE "cils_exams"
        DROP COLUMN "reviewedByAdminId",
        DROP COLUMN "reviewedAt",
        DROP COLUMN "adminNote",
        DROP COLUMN "hasAdminMarks",
        DROP COLUMN "draftMarks"
    `);
  }
}
