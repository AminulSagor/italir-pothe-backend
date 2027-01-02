import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCilsQuestionSets1798588800000 implements MigrationInterface {
  name = 'CreateCilsQuestionSets1798588800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "cils_question_sets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "skill" character varying(20) NOT NULL,
        "part" smallint NOT NULL,
        "title" character varying(200) NOT NULL,
        "content" jsonb NOT NULL,
        "itemCount" smallint NOT NULL,
        "mediaStatus" character varying(20) NOT NULL DEFAULT 'none',
        "status" character varying(20) NOT NULL DEFAULT 'draft',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_cils_question_sets" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cils_question_sets_part" CHECK ("part" BETWEEN 1 AND 2)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cils_question_sets_bank" ON "cils_question_sets" ("skill", "part", "status")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "cils_question_sets"');
  }
}
