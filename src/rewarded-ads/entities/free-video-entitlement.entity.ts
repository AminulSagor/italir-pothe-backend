import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FreeVideoGateStage } from '../types/rewarded-ad.type';

@Entity('free_video_entitlements')
@Index(['userId', 'contextId', 'gateStage'], { unique: true })
export class FreeVideoEntitlement {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 120 }) contextId: string;
  @Column({ type: 'varchar', length: 32 }) gateStage: FreeVideoGateStage;
  @Column({ type: 'uuid' }) sessionId: string;
  @Column({ type: 'timestamptz' }) grantedAt: Date;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
