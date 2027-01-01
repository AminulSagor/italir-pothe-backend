import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePlayLearn1798416000000 implements MigrationInterface {
  name = 'CreatePlayLearn1798416000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "play_learn_regions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "position" integer NOT NULL,
        "title" character varying(120) NOT NULL,
        "category" character varying(60) NOT NULL,
        "iconName" character varying(80) NOT NULL,
        "capacity" smallint NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'draft',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_play_learn_regions" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_play_learn_regions_position" UNIQUE ("position"),
        CONSTRAINT "CHK_play_learn_regions_capacity" CHECK ("capacity" BETWEEN 2 AND 3)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "play_learn_milestones" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "regionId" uuid NOT NULL,
        "position" smallint NOT NULL,
        "title" character varying(120) NOT NULL,
        "description" character varying(500) NOT NULL,
        "iconName" character varying(80) NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'live',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_play_learn_milestones" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_play_learn_milestones_position" UNIQUE ("regionId", "position"),
        CONSTRAINT "CHK_play_learn_milestones_position" CHECK ("position" BETWEEN 1 AND 3),
        CONSTRAINT "FK_play_learn_milestones_region" FOREIGN KEY ("regionId") REFERENCES "play_learn_regions"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "play_learn_skill_trails" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "milestoneId" uuid NOT NULL,
        "skill" character varying(20) NOT NULL,
        "passMark" integer,
        "passMarkQuestionCount" integer,
        "publishedPassMark" integer,
        "publishedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_play_learn_skill_trails" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_play_learn_skill_trails_skill" UNIQUE ("milestoneId", "skill"),
        CONSTRAINT "CHK_play_learn_skill_trails_pass_mark" CHECK ("passMark" IS NULL OR ("passMark" >= 1 AND "passMark" <= "passMarkQuestionCount")),
        CONSTRAINT "FK_play_learn_skill_trails_milestone" FOREIGN KEY ("milestoneId") REFERENCES "play_learn_milestones"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "play_learn_questions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "milestoneId" uuid NOT NULL,
        "skill" character varying(20) NOT NULL,
        "type" character varying(40) NOT NULL,
        "title" character varying(300) NOT NULL,
        "content" jsonb NOT NULL,
        "correctFeedback" character varying(500) NOT NULL,
        "incorrectFeedback" character varying(500) NOT NULL,
        "mediaStatus" character varying(20) NOT NULL DEFAULT 'none',
        "status" character varying(20) NOT NULL DEFAULT 'draft',
        "isPublished" boolean NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_play_learn_questions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_play_learn_questions_milestone" FOREIGN KEY ("milestoneId") REFERENCES "play_learn_milestones"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_play_learn_questions_bank" ON "play_learn_questions" ("milestoneId", "skill", "status")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "play_learn_questions"');
    await queryRunner.query('DROP TABLE "play_learn_skill_trails"');
    await queryRunner.query('DROP TABLE "play_learn_milestones"');
    await queryRunner.query('DROP TABLE "play_learn_regions"');
  }
}
