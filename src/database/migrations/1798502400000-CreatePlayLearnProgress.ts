import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePlayLearnProgress1798502400000 implements MigrationInterface {
  name = 'CreatePlayLearnProgress1798502400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "play_learn_sessions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "milestoneId" uuid NOT NULL,
        "skill" character varying(20) NOT NULL,
        "questionIds" uuid array NOT NULL,
        "passMark" integer NOT NULL,
        "publishedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'in_progress',
        "passed" boolean,
        "completedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_play_learn_sessions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_play_learn_sessions_milestone" FOREIGN KEY ("milestoneId") REFERENCES "play_learn_milestones"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_play_learn_sessions_user" ON "play_learn_sessions" ("userId", "milestoneId", "skill")',
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_play_learn_sessions_in_progress" ON "play_learn_sessions" ("userId", "milestoneId", "skill") WHERE "status" = 'in_progress'`,
    );
    await queryRunner.query(`
      CREATE TABLE "play_learn_answers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sessionId" uuid NOT NULL,
        "questionId" uuid NOT NULL,
        "isCorrect" boolean NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_play_learn_answers" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_play_learn_answers_question" UNIQUE ("sessionId", "questionId"),
        CONSTRAINT "FK_play_learn_answers_session" FOREIGN KEY ("sessionId") REFERENCES "play_learn_sessions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_play_learn_answers_question" FOREIGN KEY ("questionId") REFERENCES "play_learn_questions"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "play_learn_skips" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "milestoneId" uuid NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_play_learn_skips" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_play_learn_skips_milestone" UNIQUE ("userId", "milestoneId"),
        CONSTRAINT "FK_play_learn_skips_milestone" FOREIGN KEY ("milestoneId") REFERENCES "play_learn_milestones"("id") ON DELETE RESTRICT
      )
    `);

    // Lets the existing XP history and streak calendar record Play & Learn.
    await this.addEnumValue(
      queryRunner,
      ['quiz_session', 'lesson_completion'],
      'play_learn',
    );
    await this.addEnumValue(
      queryRunner,
      ['quiz_completed', 'survival_italian_completed'],
      'play_learn_completed',
    );
  }

  /** The added enum values stay: PostgreSQL cannot remove them. */
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "play_learn_skips"');
    await queryRunner.query('DROP TABLE "play_learn_answers"');
    await queryRunner.query('DROP TABLE "play_learn_sessions"');
  }

  /** Finds the enum by two values it already has, as its name can differ. */
  private async addEnumValue(
    queryRunner: QueryRunner,
    [first, second]: [string, string],
    value: string,
  ): Promise<void> {
    await queryRunner.query(`
      DO $$ DECLARE enum_name text; BEGIN
        FOR enum_name IN
          SELECT t.typname FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          GROUP BY t.typname
          HAVING bool_or(e.enumlabel = '${first}') AND bool_or(e.enumlabel = '${second}')
        LOOP
          EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS ''${value}''', enum_name);
        END LOOP;
      END $$
    `);
  }
}
