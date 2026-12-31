import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Free tests used and latest result per user. Levels allow the "A1+" style
 * values that the older AI Tutor level test can return.
 */
@Entity('cefr_user_states')
@Unique('UQ_cefr_user_states_user', ['userId'])
export class CefrUserState {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  /**
   * Tests that count toward the free limit: every AI Tutor level test and
   * every free CEFR test. Tests paid with a credit are not added.
   */
  @Column({ type: 'integer', default: 0 })
  testsTaken: number;

  @Column({ type: 'varchar', length: 8, nullable: true })
  speakingLevel: string | null;

  @Column({ type: 'varchar', length: 8, nullable: true })
  vocabularyLevel: string | null;

  @Column({ type: 'varchar', length: 8, nullable: true })
  grammarLevel: string | null;

  @Column({ type: 'varchar', length: 8, nullable: true })
  finalLevel: string | null;

  @Column({ type: 'text', nullable: true })
  summary: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  strengths: string[];

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  focusAreas: string[];

  @Column({ type: 'timestamptz', nullable: true })
  lastCompletedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
