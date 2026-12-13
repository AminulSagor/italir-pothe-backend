import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAudioGroups1797120000000 implements MigrationInterface {
  name = 'CreateAudioGroups1797120000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "audio_groups" (
        "name" character varying(100) PRIMARY KEY
      )
    `);
    await queryRunner.query(`
      INSERT INTO "audio_groups" ("name")
      SELECT DISTINCT "groupName" FROM "audio_lessons"
      WHERE "groupName" IS NOT NULL AND "groupName" <> ''
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "audio_groups"');
  }
}
