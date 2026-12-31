import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity('cefr_settings')
@Unique('UQ_cefr_settings_key', ['settingKey'])
export class CefrSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50, default: 'default' })
  settingKey: string;

  @Column({ type: 'boolean', default: true })
  freeTestsEnabled: boolean;

  /** Free tests per user, shared by the AI Tutor level test and the CEFR test. */
  @Column({ type: 'integer', default: 3 })
  freeTestLimit: number;

  /** Correct answers needed to pass round 1 (8 questions per skill). */
  @Column({ type: 'integer', default: 6 })
  roundOnePassMark: number;

  /** Correct answers needed to pass round 2 (7 questions per skill). */
  @Column({ type: 'integer', default: 5 })
  roundTwoPassMark: number;

  /** Correct answers out of 15 when both rounds stay on the same level. */
  @Column({ type: 'integer', default: 10 })
  sameLevelPassMark: number;

  /** AI question writing stops once the bank holds this many questions. */
  @Column({ type: 'integer', default: 10000 })
  questionBankTarget: number;

  /** A level below this keeps receiving new questions after the target. */
  @Column({ type: 'integer', default: 400 })
  minimumQuestionsPerLevel: number;

  @Column({ type: 'integer', default: 10 })
  newQuestionsPerTest: number;

  @Column({ type: 'boolean', default: true })
  creditSalesEnabled: boolean;

  /** Price of one test without a discount. */
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 4.5 })
  baseCreditPriceEur: string;

  @Column({ type: 'integer', default: 75 })
  maxDiscountPercentage: number;

  @Column({ type: 'integer', default: 1 })
  minCreditsPerPack: number;

  @Column({ type: 'integer', default: 500 })
  maxCreditsPerPack: number;

  @Column({ type: 'uuid', nullable: true })
  updatedByAdminId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
