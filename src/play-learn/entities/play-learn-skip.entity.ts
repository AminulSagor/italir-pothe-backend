import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { PlayLearnMilestone } from './play-learn-milestone.entity';

/** A milestone the student skipped. It can still be completed later. */
@Entity('play_learn_skips')
@Unique('UQ_play_learn_skips_milestone', ['userId', 'milestoneId'])
export class PlayLearnSkip {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid' })
  milestoneId: string;

  @ManyToOne(() => PlayLearnMilestone, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'milestoneId',
    foreignKeyConstraintName: 'FK_play_learn_skips_milestone',
  })
  milestone: PlayLearnMilestone;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
