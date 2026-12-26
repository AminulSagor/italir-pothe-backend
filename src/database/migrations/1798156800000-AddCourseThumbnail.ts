import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCourseThumbnail1798156800000 implements MigrationInterface {
  name = 'AddCourseThumbnail1798156800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "courses" ADD COLUMN "thumbnailFileId" uuid',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "courses" DROP COLUMN "thumbnailFileId"',
    );
  }
}
