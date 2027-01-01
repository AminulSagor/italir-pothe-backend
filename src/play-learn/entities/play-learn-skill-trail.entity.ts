import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { PlayLearnSkill } from '../types/play-learn.type';
import { PlayLearnMilestone } from './play-learn-milestone.entity';

/** One skill of one milestone: its pass mark and what students get. */
@Entity('play_learn_skill_trails')
@Unique('UQ_play_learn_skill_trails_skill', ['milestoneId', 'skill'])
@Check(
  'CHK_play_learn_skill_trails_pass_mark',
  `"passMark" IS NULL OR ("passMark" >= 1 AND "passMark" <= "passMarkQuestionCount")`,
)
export class PlayLearnSkillTrail {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  milestoneId: string;

  @ManyToOne(() => PlayLearnMilestone, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'milestoneId',
    foreignKeyConstraintName: 'FK_play_learn_skill_trails_milestone',
  })
  milestone: PlayLearnMilestone;

  @Column({ type: 'varchar', length: 20 })
  skill: PlayLearnSkill;

  @Column({ type: 'integer', nullable: true })
  passMark: number | null;

  /**
   * Active questions when the pass mark was set. When the number of active
   * questions differs, the admin must set the pass mark again.
   */
  @Column({ type: 'integer', nullable: true })
  passMarkQuestionCount: number | null;

  /** The pass mark students play with until the next publish. */
  @Column({ type: 'integer', nullable: true })
  publishedPassMark: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
