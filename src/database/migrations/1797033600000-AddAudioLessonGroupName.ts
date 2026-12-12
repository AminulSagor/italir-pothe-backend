import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAudioLessonGroupName1797033600000 implements MigrationInterface {
  name = 'AddAudioLessonGroupName1797033600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "audio_lessons" ADD COLUMN "groupName" character varying(100)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "audio_lessons" DROP COLUMN "groupName"',
    );
  }
}
