import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import {
  CefrLevel,
  CefrQuestionStatus,
  CefrSkill,
} from '../types/cefr-test.type';

@Entity('cefr_questions')
@Unique('UQ_cefr_questions_content_hash', ['contentHash'])
@Index('IDX_cefr_questions_pick', ['level', 'questionType', 'status'])
@Check('CHK_cefr_questions_type', `"questionType" BETWEEN 1 AND 30`)
export class CefrQuestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 2 })
  level: CefrLevel;

  /** 1 to 30, matching screens Q01 to Q30 in the app. */
  @Column({ type: 'smallint' })
  questionType: number;

  @Column({ type: 'varchar', length: 20 })
  skill: CefrSkill;

  /** What the app shows. Must never contain the answer. */
  @Column({ type: 'jsonb' })
  content: Record<string, unknown>;

  /** Server only. */
  @Column({ type: 'jsonb' })
  answer: Record<string, unknown>;

  /** Stops the same question from being stored twice. */
  @Column({ type: 'varchar', length: 64 })
  contentHash: string;

  @Column({ type: 'varchar', length: 20, default: CefrQuestionStatus.ACTIVE })
  status: CefrQuestionStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
