import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { PlayLearnVisibility } from '../types/play-learn.type';

@Entity('play_learn_regions')
@Unique('UQ_play_learn_regions_position', ['position'])
@Check('CHK_play_learn_regions_capacity', `"capacity" BETWEEN 2 AND 3`)
export class PlayLearnRegion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'integer' })
  position: number;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  /** Short label above the title, for example "Dining". */
  @Column({ type: 'varchar', length: 60 })
  category: string;

  @Column({ type: 'varchar', length: 80 })
  iconName: string;

  /** How many milestones this region holds. */
  @Column({ type: 'smallint' })
  capacity: number;

  @Column({ type: 'varchar', length: 20, default: PlayLearnVisibility.DRAFT })
  status: PlayLearnVisibility;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
