import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import type { PlayLearnQuestionContent } from '../types/play-learn.type';
import {
  PlayLearnMediaStatus,
  PlayLearnQuestionStatus,
  PlayLearnSkill,
} from '../types/play-learn.type';
import { PlayLearnMilestone } from './play-learn-milestone.entity';

@Entity('play_learn_questions')
@Index('IDX_play_learn_questions_bank', ['milestoneId', 'skill', 'status'])
export class PlayLearnQuestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  milestoneId: string;

  @ManyToOne(() => PlayLearnMilestone, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'milestoneId',
    foreignKeyConstraintName: 'FK_play_learn_questions_milestone',
  })
  milestone: PlayLearnMilestone;

  @Column({ type: 'varchar', length: 20 })
  skill: PlayLearnSkill;

  /** One of the keys in PLAY_LEARN_QUESTION_TYPES. */
  @Column({ type: 'varchar', length: 40 })
  type: string;

  /** Taken from the content, for lists and search. */
  @Column({ type: 'varchar', length: 300 })
  title: string;

  /** The whole admin form, answers included. Never send it to students. */
  @Column({ type: 'jsonb' })
  content: PlayLearnQuestionContent;

  @Column({ type: 'varchar', length: 500 })
  correctFeedback: string;

  @Column({ type: 'varchar', length: 500 })
  incorrectFeedback: string;

  @Column({ type: 'varchar', length: 20, default: PlayLearnMediaStatus.NONE })
  mediaStatus: PlayLearnMediaStatus;

  /** What the admin wants after the next publish. */
  @Column({
    type: 'varchar',
    length: 20,
    default: PlayLearnQuestionStatus.DRAFT,
  })
  status: PlayLearnQuestionStatus;

  /**
   * What students get now. It changes only on publish, so a question that is
   * drafted or deleted stays in play until then.
   */
  @Column({ type: 'boolean', default: false })
  isPublished: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
