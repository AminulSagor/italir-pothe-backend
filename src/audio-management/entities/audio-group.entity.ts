import { Entity, PrimaryColumn } from 'typeorm';

@Entity('audio_groups')
export class AudioGroup {
  @PrimaryColumn({ type: 'varchar', length: 100 })
  name: string;
}
