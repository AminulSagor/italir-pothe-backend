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

import { PlayLearnVisibility } from '../types/play-learn.type';
import { PlayLearnRegion } from './play-learn-region.entity';

@Entity('play_learn_milestones')
@Unique('UQ_play_learn_milestones_position', ['regionId', 'position'])
@Check('CHK_play_learn_milestones_position', `"position" BETWEEN 1 AND 3`)
export class PlayLearnMilestone {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  regionId: string;

  @ManyToOne(() => PlayLearnRegion, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'regionId',
    foreignKeyConstraintName: 'FK_play_learn_milestones_region',
  })
  region: PlayLearnRegion;

  /** Place inside the region. */
  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 500 })
  description: string;

  @Column({ type: 'varchar', length: 80 })
  iconName: string;

  /** Live alone is not enough: students also need all four skills published. */
  @Column({ type: 'varchar', length: 20, default: PlayLearnVisibility.LIVE })
  status: PlayLearnVisibility;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
