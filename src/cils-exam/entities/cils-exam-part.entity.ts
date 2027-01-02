import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import type {
  CilsPart,
  CilsResponse,
  CilsSetContent,
} from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';
import { CilsExam } from './cils-exam.entity';

/** The questions and answers of one part of an exam. */
@Entity('cils_exam_parts')
@Unique('UQ_cils_exam_parts_part', ['examId', 'skill', 'part'])
@Check('CHK_cils_exam_parts_part', `"part" BETWEEN 1 AND 2`)
@Check('CHK_cils_exam_parts_score', `"score" BETWEEN 0 AND 6`)
@Check('CHK_cils_exam_parts_admin_score', `"adminScore" BETWEEN 0 AND 6`)
export class CilsExamPart {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  examId: string;

  @ManyToOne(() => CilsExam, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'examId',
    foreignKeyConstraintName: 'FK_cils_exam_parts_exam',
  })
  exam: CilsExam;

  @Column({ type: 'varchar', length: 20 })
  skill: CilsSkill;

  @Column({ type: 'smallint' })
  part: CilsPart;

  @Column({ type: 'uuid' })
  questionSetId: string;

  /**
   * A copy of the question set, answers included, so a later admin edit does
   * not change this exam. Never send it to students.
   */
  @Column({ type: 'jsonb' })
  content: CilsSetContent;

  @Column({ type: 'jsonb', nullable: true })
  response: CilsResponse | null;

  @Column({ type: 'timestamptz', nullable: true })
  answeredAt: Date | null;

  /** From here on the answer can no longer change. */
  @Column({ type: 'timestamptz', nullable: true })
  lockedAt: Date | null;

  /** 0 to 6, not rounded. Null while it is not marked. An admin never changes it. */
  @Column({ type: 'double precision', nullable: true })
  score: number | null;

  /** Published mark of the admin. It counts in place of the score. */
  @Column({ type: 'double precision', nullable: true })
  adminScore: number | null;

  /** Written by the AI, in Italian. */
  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  /** Speaking only: talks opened with the AI examiner. */
  @Column({ type: 'smallint', default: 0 })
  voiceSessions: number;

  /** Speaking only: the AI examiner could not be opened at least once. */
  @Column({ type: 'boolean', default: false })
  examinerFailed: boolean;

  /** Speaking only. */
  @Column({ type: 'uuid', nullable: true })
  recordingFileId: string | null;
}
