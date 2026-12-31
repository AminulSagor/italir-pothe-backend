import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import {
  CefrLevel,
  CefrTestChargeSource,
  CefrTestStatus,
} from '../types/cefr-test.type';

@Entity('cefr_tests')
@Index('IDX_cefr_tests_user_created', ['userId', 'createdAt'])
export class CefrTest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 20, default: CefrTestStatus.IN_PROGRESS })
  status: CefrTestStatus;

  @Column({ type: 'varchar', length: 20 })
  chargeSource: CefrTestChargeSource;

  /** Purchase that paid for this test. */
  @Column({ type: 'uuid', nullable: true })
  creditGrantId: string | null;

  /** Limits how often the paid live speaking part can be opened. */
  @Column({ type: 'integer', default: 0 })
  voiceSessionsStarted: number;

  @Column({ type: 'varchar', length: 2, nullable: true })
  speakingLevel: CefrLevel | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  vocabularyLevel: CefrLevel | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  grammarLevel: CefrLevel | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  finalLevel: CefrLevel | null;

  /** Ratings returned by the speaking scorer. */
  @Column({ type: 'jsonb', nullable: true })
  speakingScore: Record<string, unknown> | null;

  /** Strength and improvement text shown on the result screen. */
  @Column({ type: 'jsonb', nullable: true })
  feedback: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
