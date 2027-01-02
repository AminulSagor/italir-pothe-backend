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

  @Column({ type: 'boolean', default: true })
  freeTestsEnabled: boolean;

  /** Free exams for every student, once. */
  @Column({ type: 'integer', default: 1 })
  freeTestLimit: number;

  @Column({ type: 'boolean', default: true })
  creditSalesEnabled: boolean;

  /** Price of one full exam without a discount. */
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 12 })
  baseCreditPriceEur: string;

  @Column({ type: 'integer', default: 60 })
  maxDiscountPercentage: number;

  @Column({ type: 'integer', default: 1 })
  minCreditsPerPack: number;

  @Column({ type: 'integer', default: 200 })
  maxCreditsPerPack: number;

  @Column({ type: 'uuid', nullable: true })
  updatedByAdminId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
