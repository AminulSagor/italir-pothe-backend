import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { CefrQuestion } from './cefr-question.entity';
import { CefrTest } from './cefr-test.entity';

/** One row per question given in a test; the answer columns fill in later. */
@Entity('cefr_test_answers')
@Unique('UQ_cefr_test_answers_position', ['testId', 'position'])
@Unique('UQ_cefr_test_answers_question', ['testId', 'questionId'])
@Index('IDX_cefr_test_answers_question', ['questionId'])
@Check('CHK_cefr_test_answers_position', `"position" BETWEEN 1 AND 30`)
@Check('CHK_cefr_test_answers_round', `"round" IN (1, 2)`)
export class CefrTestAnswer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  testId: string;

  @ManyToOne(() => CefrTest, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'testId',
    foreignKeyConstraintName: 'FK_cefr_test_answers_test',
  })
  test: CefrTest;

  @Column({ type: 'uuid' })
  questionId: string;

  @ManyToOne(() => CefrQuestion, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'questionId',
    foreignKeyConstraintName: 'FK_cefr_test_answers_question',
  })
  question: CefrQuestion;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'smallint' })
  round: number;

  @Column({ type: 'jsonb', nullable: true })
  response: Record<string, unknown> | null;

  @Column({ type: 'boolean', nullable: true })
  isCorrect: boolean | null;

  @Column({ type: 'timestamptz', nullable: true })
  answeredAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
