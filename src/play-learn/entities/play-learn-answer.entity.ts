import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { PlayLearnQuestion } from './play-learn-question.entity';
import { PlayLearnSession } from './play-learn-session.entity';

/** A checked question of a play. It can be answered only once per play. */
@Entity('play_learn_answers')
@Unique('UQ_play_learn_answers_question', ['sessionId', 'questionId'])
export class PlayLearnAnswer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => PlayLearnSession, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'sessionId',
    foreignKeyConstraintName: 'FK_play_learn_answers_session',
  })
  session: PlayLearnSession;

  @Column({ type: 'uuid' })
  questionId: string;

  @ManyToOne(() => PlayLearnQuestion, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'questionId',
    foreignKeyConstraintName: 'FK_play_learn_answers_question',
  })
  question: PlayLearnQuestion;

  @Column({ type: 'boolean' })
  isCorrect: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
