import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAudioLessons1796688000000 implements MigrationInterface {
  name = 'CreateAudioLessons1796688000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "audio_lessons" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "slug" character varying(220) NOT NULL,
        "lessonLabel" character varying(100) NOT NULL,
        "title" character varying(180) NOT NULL,
        "bengaliTitle" character varying(180),
        "description" text,
        "transcript" text,
        "translation" text,
        "status" character varying(30) NOT NULL DEFAULT 'draft',
        "isPublic" boolean NOT NULL DEFAULT false,
        "audioStorageKey" character varying(700) NOT NULL,
        "fileName" character varying(255) NOT NULL,
        "mimeType" character varying(120) NOT NULL DEFAULT 'audio/mpeg',
        "fileSizeBytes" bigint NOT NULL,
        "durationSeconds" integer NOT NULL,
        "createdByAdminId" character varying(80) NOT NULL,
        "updatedByAdminId" character varying(80),
        "publishedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audio_lessons" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_audio_lessons_slug" UNIQUE ("slug"),
        CONSTRAINT "CHK_audio_lessons_status" CHECK ("status" IN ('draft', 'published')),
        CONSTRAINT "CHK_audio_lessons_draft_not_public" CHECK ("status" = 'published' OR "isPublic" = false),
        CONSTRAINT "CHK_audio_lessons_duration" CHECK ("durationSeconds" > 0),
        CONSTRAINT "CHK_audio_lessons_file_size" CHECK ("fileSizeBytes" > 0)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_audio_lessons_status" ON "audio_lessons" ("status")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_audio_lessons_is_public" ON "audio_lessons" ("isPublic")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_audio_lessons_created_by" ON "audio_lessons" ("createdByAdminId")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "audio_lessons"');
  }
}
