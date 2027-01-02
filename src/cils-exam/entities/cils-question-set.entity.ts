import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import type { CilsPart, CilsSetContent } from '../types/cils-exam.type';
import {
  CilsMediaStatus,
  CilsSetStatus,
  CilsSkill,
} from '../types/cils-exam.type';

/**
 * All questions of one part of the exam. A student gets one random published
 * set for every part.
 */
@Entity('cils_question_sets')
@Index('IDX_cils_question_sets_bank', ['skill', 'part', 'status'])
@Check('CHK_cils_question_sets_part', `"part" BETWEEN 1 AND 2`)
export class CilsQuestionSet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20 })
  skill: CilsSkill;

  @Column({ type: 'smallint' })
  part: CilsPart;

  /** Helps the admin to organize the bank. Never send it to students. */
  @Column({ type: 'varchar', length: 200 })
  title: string;

  /** The whole admin form, answers included. Never send it to students. */
  @Column({ type: 'jsonb' })
  content: CilsSetContent;

  /** Questions, blanks, texts, pictures, messages, roles or options. */
  @Column({ type: 'smallint' })
  itemCount: number;

  @Column({ type: 'varchar', length: 20, default: CilsMediaStatus.NONE })
  mediaStatus: CilsMediaStatus;

  @Column({ type: 'varchar', length: 20, default: CilsSetStatus.DRAFT })
  status: CilsSetStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
