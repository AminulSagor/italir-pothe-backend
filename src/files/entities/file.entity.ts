import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintNumberTransformer } from './bigint-number.transformer';

export enum FilePurpose {
  COURSE_COVER = 'course_cover',
  LESSON_VIDEO = 'lesson_video',
  LESSON_AUDIO = 'lesson_audio',
  LESSON_IMAGE = 'lesson_image',
  LESSON_PDF = 'lesson_pdf',
  QUIZ_AUDIO = 'quiz_audio',
  QUIZ_IMAGE = 'quiz_image',
  EXAM_SPEAKING_AUDIO = 'exam_speaking_audio',
  CERTIFICATE_PDF = 'certificate_pdf',
  SURVIVAL_AUDIO = 'survival_audio',
  SURVIVAL_IMAGE = 'survival_image',
  SURVIVAL_PDF = 'survival_pdf',
  SKILL_BUILDER_VIDEO = 'skill_builder_video',
  SKILL_BUILDER_AUDIO = 'skill_builder_audio',
  SKILL_BUILDER_PDF = 'skill_builder_pdf',
  CAF_HERO_VIDEO = 'caf_hero_video',
  CAF_CHECKLIST_PDF = 'caf_checklist_pdf',
  PROFILE_AVATAR = 'profile_avatar',
  REPORT_EVIDENCE = 'report_evidence',
  WEBINAR_THUMBNAIL = 'webinar_thumbnail',
  NOTIFICATION_IMAGE = 'notification_image',
  CV_PHOTO = 'cv_photo',
  CV_TEMPLATE_THUMBNAIL = 'cv_template_thumbnail',
  CV_GENERATED_IMAGE = 'cv_generated_image',
  CV_REFERENCE_IMAGE = 'cv_reference_image',
  PLAY_LEARN_AUDIO = 'play_learn_audio',
  PLAY_LEARN_IMAGE = 'play_learn_image',
  CILS_AUDIO = 'cils_audio',
  CILS_IMAGE = 'cils_image',
  CILS_SPEAKING_AUDIO = 'cils_speaking_audio',
}

export enum FileVisibility {
  PRIVATE = 'private',
  PUBLIC = 'public',
}

export enum FileUploadStatus {
  PENDING = 'pending',
  UPLOADED = 'uploaded',
  FAILED = 'failed',
  ARCHIVED = 'archived',
}

export enum PdfProcessingStatus {
  NOT_REQUIRED = 'not_required',
  PENDING = 'pending',
  PROCESSING = 'processing',
  READY = 'ready',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

@Entity('files')
export class File {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 80, nullable: true })
  ownerUserId: string | null;

  @Index()
  @Column({ type: 'varchar', length: 80, nullable: true })
  createdByAdminId: string | null;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 700 })
  storageKey: string;

  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  @Column({ type: 'varchar', length: 120 })
  mimeType: string;

  @Column({
    type: 'bigint',
    transformer: bigintNumberTransformer,
  })
  sizeBytes: number;

  @Column({ type: 'varchar', length: 80 })
  filePurpose: FilePurpose;

  @Column({
    type: 'varchar',
    length: 30,
    default: FileVisibility.PRIVATE,
  })
  visibility: FileVisibility;

  @Column({
    type: 'varchar',
    length: 30,
    default: FileUploadStatus.UPLOADED,
  })
  uploadStatus: FileUploadStatus;

  @Column({ type: 'timestamptz', nullable: true })
  uploadedAt: Date | null;

  @Column({ type: 'integer', nullable: true })
  pageCount: number | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: PdfProcessingStatus.NOT_REQUIRED,
  })
  pdfProcessingStatus: PdfProcessingStatus;

  @Column({ type: 'boolean', default: false })
  pdfLinearized: boolean;

  @Column({ type: 'text', nullable: true })
  pdfProcessingError: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pdfProcessedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
