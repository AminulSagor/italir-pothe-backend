import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCilsExams1798675200000 implements MigrationInterface {
  name = 'CreateCilsExams1798675200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "cils_exams" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'prepared',
        "currentSkill" character varying(20) NOT NULL DEFAULT 'listening',
        "startsAt" TIMESTAMP WITH TIME ZONE,
        "endsAt" TIMESTAMP WITH TIME ZONE,
        "speakingSeconds" integer NOT NULL,
        "startedAt" TIMESTAMP WITH TIME ZONE,
        "finishedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cils_exams" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_cils_exams_user_created" ON "cils_exams" ("userId", "createdAt")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_cils_exams_due" ON "cils_exams" ("status", "endsAt")',
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cils_exams_open" ON "cils_exams" ("userId") WHERE "status" IN ('prepared', 'in_progress')`,
    );
    await queryRunner.query(`
      CREATE TABLE "cils_exam_parts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "examId" uuid NOT NULL,
        "skill" character varying(20) NOT NULL,
        "part" smallint NOT NULL,
        "questionSetId" uuid NOT NULL,
        "content" jsonb NOT NULL,
        "response" jsonb,
        "answeredAt" TIMESTAMP WITH TIME ZONE,
        "lockedAt" TIMESTAMP WITH TIME ZONE,
        "score" double precision,
        CONSTRAINT "PK_cils_exam_parts" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cils_exam_parts_part" UNIQUE ("examId", "skill", "part"),
        CONSTRAINT "CHK_cils_exam_parts_part" CHECK ("part" BETWEEN 1 AND 2),
        CONSTRAINT "CHK_cils_exam_parts_score" CHECK ("score" BETWEEN 0 AND 6),
        CONSTRAINT "FK_cils_exam_parts_exam" FOREIGN KEY ("examId") REFERENCES "cils_exams"("id") ON DELETE CASCADE
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "cils_exam_parts"');
    await queryRunner.query('DROP TABLE "cils_exams"');
  }
}
