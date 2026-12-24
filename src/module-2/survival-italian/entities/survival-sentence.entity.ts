import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('survival_sentences')
export class SurvivalSentence {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_survival_sentences_situation')
  @Column({ type: 'uuid' })
  situationId: string;

  @Column({ type: 'varchar', length: 300 })
  italianSentence: string;

  @Column({ type: 'varchar', length: 300 })
  bengaliTranslation: string;

  @Column({ type: 'integer', default: 0 })
  sortOrder: number;

  @Column({ type: 'uuid', nullable: true })
  createdByAdminId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
