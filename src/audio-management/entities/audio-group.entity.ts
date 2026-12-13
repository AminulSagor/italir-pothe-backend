import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('audio_groups')
export class AudioGroup {
  @PrimaryColumn({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'boolean', default: false })
  isRemoved: boolean;
}
