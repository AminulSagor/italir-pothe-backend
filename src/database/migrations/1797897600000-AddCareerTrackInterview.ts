import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCareerTrackInterview1797897600000 implements MigrationInterface {
  name = 'AddCareerTrackInterview1797897600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "skill_builder_career_tracks"
        ADD COLUMN "interviewTitle" character varying(160),
        ADD COLUMN "interviewSubtitleBn" character varying(160),
        ADD COLUMN "interviewHeading" character varying(160),
        ADD COLUMN "interviewDescriptionBn" character varying(500),
        ADD COLUMN "interviewVideoTitle" character varying(160),
        ADD COLUMN "interviewVideoFileId" uuid
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_career_tracks_interview_video" ON "skill_builder_career_tracks" ("interviewVideoFileId")',
    );
    await queryRunner.query(
      'ALTER TABLE "skill_builder_modules" ADD COLUMN "isInterview" boolean NOT NULL DEFAULT false',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "skill_builder_modules" DROP COLUMN "isInterview"',
    );
    await queryRunner.query('DROP INDEX "IDX_career_tracks_interview_video"');
    await queryRunner.query(`
      ALTER TABLE "skill_builder_career_tracks"
        DROP COLUMN "interviewVideoFileId",
        DROP COLUMN "interviewVideoTitle",
        DROP COLUMN "interviewDescriptionBn",
        DROP COLUMN "interviewHeading",
        DROP COLUMN "interviewSubtitleBn",
        DROP COLUMN "interviewTitle"
    `);
  }
}
