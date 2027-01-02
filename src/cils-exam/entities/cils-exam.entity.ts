import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import type { CilsAdminMarks, CilsModuleScores } from '../types/cils-exam.type';
import {
  CilsChargeSource,
  CilsExamStatus,
  CilsSkill,
} from '../types/cils-exam.type';

/** One full exam of a student: all four modules, one after another. */
@Entity('cils_exams')
@Index('IDX_cils_exams_user_created', ['userId', 'createdAt'])
@Index('IDX_cils_exams_due', ['status', 'endsAt'])
@Index('UQ_cils_exams_open', ['userId'], {
  unique: true,
  where: `"status" IN ('prepared', 'in_progress')`,
})
export class CilsExam {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 20, default: CilsExamStatus.PREPARED })
  status: CilsExamStatus;

  /** The open module. During a break it is already the next one. */
  @Column({ type: 'varchar', length: 20, default: CilsSkill.LISTENING })
  currentSkill: CilsSkill;

  /** Time of the current module. In the future during a break. */
  @Column({ type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  /** Length of the speaking module. It depends on its question set. */
  @Column({ type: 'integer' })
  speakingSeconds: number;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  /** When the AI marks it, or tries again after a problem. */
  @Column({ type: 'timestamptz', nullable: true })
  gradeAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  gradingAttempts: number;

  /** The student gets the result at this time, if the marks are ready. */
  @Column({ type: 'timestamptz', nullable: true })
  resultAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** 0 to 12 for each module. */
  @Column({ type: 'jsonb', nullable: true })
  moduleScores: CilsModuleScores | null;

  @Column({ type: 'smallint', nullable: true })
  totalScore: number | null;

  @Column({ type: 'boolean', nullable: true })
  passed: boolean | null;

  /** Saved by the admin, but the student does not see them yet. */
  @Column({ type: 'jsonb', nullable: true })
  draftMarks: CilsAdminMarks | null;

  /** At least one published mark comes from the admin. */
  @Column({ type: 'boolean', default: false })
  hasAdminMarks: boolean;

  /** Only for admins. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  adminNote: string | null;

  /** The last change of the marks or the note by an admin. */
  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedByAdminId: string | null;

  /** Null until the exam starts. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  chargeSource: CilsChargeSource | null;

  /** The purchase a credit came from. */
  @Column({ type: 'uuid', nullable: true })
  creditGrantId: string | null;

  /** Set when the free exam or the credit was given back. */
  @Column({ type: 'timestamptz', nullable: true })
  creditReturnedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
