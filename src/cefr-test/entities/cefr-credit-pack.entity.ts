import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Admin rule behind one CEFR store package. One credit is the single test,
 * everything above is a discounted pack. The price and the store product IDs
 * live in the store package.
 */
@Entity('cefr_credit_packs')
@Unique('UQ_cefr_credit_packs_package', ['packageId'])
export class CefrCreditPack {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  packageId: string;

  @Column({ type: 'integer' })
  credits: number;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  discountPercentage: string;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
