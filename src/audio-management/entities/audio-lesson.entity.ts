import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { bigintNumberTransformer } from '../../files/entities/bigint-number.transformer';

export enum AudioLessonStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
}

@Entity('audio_lessons')
@Check(
  'CHK_audio_lessons_draft_not_public',
  `"status" = 'published' OR "isPublic" = false`,
)
export class AudioLesson {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 220 })
  slug: string;

  @Column({ type: 'varchar', length: 100 })
  lessonLabel: string;

  @Column({ type: 'varchar', length: 180 })
  title: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  groupName: string | null;

  @Column({ type: 'varchar', length: 180, nullable: true })
  bengaliTitle: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  transcript: string | null;

  @Column({ type: 'text', nullable: true })
  translation: string | null;

  @Index()
  @Column({ type: 'varchar', length: 30, default: AudioLessonStatus.DRAFT })
  status: AudioLessonStatus;

  @Index()
  @Column({ type: 'boolean', default: false })
  isPublic: boolean;

  @Column({ type: 'varchar', length: 700 })
  audioStorageKey: string;

  @Column({ type: 'varchar', length: 255 })
  fileName: string;

  @Column({ type: 'varchar', length: 120, default: 'audio/mpeg' })
  mimeType: string;

  @Column({ type: 'bigint', transformer: bigintNumberTransformer })
  fileSizeBytes: number;

  @Column({ type: 'integer' })
  durationSeconds: number;

  @Index()
  @Column({ type: 'varchar', length: 80 })
  createdByAdminId: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  updatedByAdminId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
