import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSkillBuilderModulePdf1797984000000 implements MigrationInterface {
  name = 'AddSkillBuilderModulePdf1797984000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "skill_builder_modules" ADD COLUMN "theoryResourceFileId" uuid',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_skill_builder_modules_theory_file" ON "skill_builder_modules" ("theoryResourceFileId")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "IDX_skill_builder_modules_theory_file"',
    );
    await queryRunner.query(
      'ALTER TABLE "skill_builder_modules" DROP COLUMN "theoryResourceFileId"',
    );
  }
}
