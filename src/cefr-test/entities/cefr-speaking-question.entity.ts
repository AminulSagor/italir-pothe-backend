import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('cefr_speaking_questions')
@Index('IDX_cefr_speaking_questions_step', ['step', 'isActive'])
@Check('CHK_cefr_speaking_questions_step', `"step" BETWEEN 1 AND 7`)
export class CefrSpeakingQuestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 1 is the easiest (A1), 7 is the hardest (C2). */
  @Column({ type: 'smallint' })
  step: number;

  @Column({ type: 'text' })
  question: string;

  @Column({ type: 'text', nullable: true })
  followUp: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
