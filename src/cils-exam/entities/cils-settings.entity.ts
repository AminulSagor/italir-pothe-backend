import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/** One row with the choices of the admin. */
@Entity('cils_settings')
@Unique('UQ_cils_settings_key', ['settingKey'])
export class CilsSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50, default: 'default' })
  settingKey: string;

  /** How long a student waits for the result after the exam. */
  @Column({ type: 'integer', default: 20 })
  resultDelayMinutes: number;

  @Column({ type: 'uuid', nullable: true })
  updatedByAdminId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
