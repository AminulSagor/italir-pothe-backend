import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAudioGroupRemoval1797206400000 implements MigrationInterface {
  name = 'AddAudioGroupRemoval1797206400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "audio_groups" ADD COLUMN "isRemoved" boolean NOT NULL DEFAULT false',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "audio_groups" DROP COLUMN "isRemoved"',
    );
  }
}
