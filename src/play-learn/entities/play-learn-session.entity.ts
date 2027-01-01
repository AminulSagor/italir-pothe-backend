import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import {
  PlayLearnSessionStatus,
  PlayLearnSkill,
} from '../types/play-learn.type';
import { PlayLearnMilestone } from './play-learn-milestone.entity';

/** One play of a skill, from the first question to the result page. */
@Entity('play_learn_sessions')
@Index('IDX_play_learn_sessions_user', ['userId', 'milestoneId', 'skill'])
@Index(
  'UQ_play_learn_sessions_in_progress',
  ['userId', 'milestoneId', 'skill'],
  { unique: true, where: `"status" = 'in_progress'` },
)
export class PlayLearnSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid' })
  milestoneId: string;

  @ManyToOne(() => PlayLearnMilestone, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'milestoneId',
    foreignKeyConstraintName: 'FK_play_learn_sessions_milestone',
  })
  milestone: PlayLearnMilestone;

  @Column({ type: 'varchar', length: 20 })
  skill: PlayLearnSkill;

  /** Questions of this play, in order. A later publish does not change them. */
  @Column({ type: 'uuid', array: true })
  questionIds: string[];

  @Column({ type: 'integer' })
  passMark: number;

  /** Publish this play belongs to. An older unfinished play is not resumed. */
  @Column({ type: 'timestamptz' })
  publishedAt: Date;

  @Column({
    type: 'varchar',
    length: 20,
    default: PlayLearnSessionStatus.IN_PROGRESS,
  })
  status: PlayLearnSessionStatus;

  /** Empty until the play is finished. */
  @Column({ type: 'boolean', nullable: true })
  passed: boolean | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
