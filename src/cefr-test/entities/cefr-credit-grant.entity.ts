import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Test credits from one paid order. Kept per order so that a refund only
 * takes back the unused credits of that order.
 */
@Entity('cefr_credit_grants')
@Unique('UQ_cefr_credit_grants_order', ['orderId'])
@Index('IDX_cefr_credit_grants_user', ['userId'])
@Check('CHK_cefr_credit_grants_remaining', `"remainingCredits" >= 0`)
export class CefrCreditGrant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  orderId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'integer' })
  totalCredits: number;

  @Column({ type: 'integer' })
  remainingCredits: number;

  /** Unused credits taken back by refunds. */
  @Column({ type: 'integer', default: 0 })
  revokedCredits: number;

  /** Set when the whole order was refunded. */
  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  /** Blocks the credits while an admin refund is running at the store. */
  @Column({ type: 'boolean', default: false })
  refundHold: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  refundRequestedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  refundRequestReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** Credits already spent on tests. */
export const getUsedCefrCredits = (grant: CefrCreditGrant): number =>
  grant.totalCredits - grant.remainingCredits - grant.revokedCredits;
