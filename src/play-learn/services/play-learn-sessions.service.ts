import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';

import { DailyChallengesService } from '../../module-2/daily-challenges/services/daily-challenges.service';
import { LearningActivityType } from '../../module-2/daily-challenges/types/daily-challenge.type';
import { LeaderboardXpSourceType } from '../../module-2/leaderboard/types/leaderboard.type';
import { LeaderboardXpService } from '../../module-2/leaderboard/services/leaderboard-xp.service';
import { ScoringService } from '../../module-2/scoring/services/scoring.service';
import { StreakService } from '../../module-2/scoring/services/streak.service';
import { PLAY_LEARN_QUESTION_TYPES } from '../constants/play-learn-question-types.constant';
import { PLAY_LEARN_STUDENT_TYPES } from '../constants/play-learn-student-types.constant';
import {
  SubmitPlayLearnAnswerDto,
  SubmitPlayLearnOpenAnswerDto,
} from '../dto/play-learn-student.dto';
import { PlayLearnAnswer } from '../entities/play-learn-answer.entity';
import { PlayLearnQuestion } from '../entities/play-learn-question.entity';
import { PlayLearnSession } from '../entities/play-learn-session.entity';
import { PlayLearnSkillTrail } from '../entities/play-learn-skill-trail.entity';
import {
  PLAY_LEARN_XP_PER_CORRECT,
  type PlayLearnReview,
  PlayLearnSessionStatus,
  PlayLearnSkill,
} from '../types/play-learn.type';
import {
  isCorrectAnswer,
  readMissingParts,
} from '../utils/play-learn-answer.util';
import { PlayLearnMediaService } from './play-learn-media.service';
import { PlayLearnOpenAnswersService } from './play-learn-open-answers.service';
import { PlayLearnProgressService } from './play-learn-progress.service';

const UNIQUE_VIOLATION = '23505';
const REWARD_ATTEMPTS = 5;

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: string }).code === UNIQUE_VIOLATION;

/** Playing one skill: its questions, answers and result. */
@Injectable()
export class PlayLearnSessionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly progressService: PlayLearnProgressService,
    private readonly mediaService: PlayLearnMediaService,
    private readonly openAnswersService: PlayLearnOpenAnswersService,
    private readonly scoringService: ScoringService,
    private readonly streakService: StreakService,
    private readonly leaderboardXpService: LeaderboardXpService,
    private readonly dailyChallengesService: DailyChallengesService,
  ) {}

  /** Continues an unfinished play, or starts a new one. */
  async start(userId: string, milestoneId: string, skill: PlayLearnSkill) {
    await this.progressService.assertCanPlay(userId, milestoneId, skill);
    const session = await this.dataSource.transaction((manager) =>
      this.findOrCreate(manager, userId, milestoneId, skill),
    );

    const manager = this.dataSource.manager;
    const [questions, answers] = await Promise.all([
      this.findQuestions(manager, session),
      manager.findBy(PlayLearnAnswer, { sessionId: session.id }),
    ]);
    const links = new Map(
      (await this.mediaService.getLinks(questions)).map((link) => [
        link.fileId,
        link,
      ]),
    );
    const results = new Map(
      answers.map((answer) => [answer.questionId, answer.isCorrect]),
    );
    return {
      id: session.id,
      milestoneId,
      skill,
      passMark: session.passMark,
      questionCount: questions.length,
      xpPerCorrect: PLAY_LEARN_XP_PER_CORRECT,
      questions: questions.map((question) => ({
        id: question.id,
        type: question.type,
        label: PLAY_LEARN_QUESTION_TYPES[question.type].label,
        content: PLAY_LEARN_STUDENT_TYPES[question.type].view(question.content),
        // The file name is left out: it can give the answer away.
        media: this.mediaService.readFileIds(question).flatMap((fileId) => {
          const link = links.get(fileId.toLowerCase());
          return link
            ? [{ fileId, url: link.url, durationSeconds: link.durationSeconds }]
            : [];
        }),
        /** Empty until the question is answered. */
        isCorrect: results.get(question.id) ?? null,
      })),
    };
  }

  /** Checks an answer once. Sending it again returns the first result. */
  async answer(
    userId: string,
    sessionId: string,
    dto: SubmitPlayLearnAnswerDto,
  ) {
    const { question, saved } = await this.findAsked(
      userId,
      sessionId,
      dto.questionId,
    );
    if (saved) return this.describe(question, saved.isCorrect);

    const type = PLAY_LEARN_STUDENT_TYPES[question.type];
    const solution = type.solution?.(question.content);
    if (!solution) {
      throw new BadRequestException('Send this answer as an open answer.');
    }
    const missing = readMissingParts(solution, dto);
    if (missing.length) {
      throw new BadRequestException(`Send ${missing.join(' and ')}.`);
    }
    return this.describe(
      question,
      await this.saveOnce(
        userId,
        sessionId,
        question.id,
        isCorrectAnswer(type, question.content, solution, dto),
      ),
    );
  }

  /**
   * The same for a spoken or free written answer. When it cannot be checked
   * nothing is saved, so the student is never marked wrong for that.
   */
  async answerOpen(
    userId: string,
    sessionId: string,
    dto: SubmitPlayLearnOpenAnswerDto,
    recording?: Buffer,
  ) {
    const { question, saved } = await this.findAsked(
      userId,
      sessionId,
      dto.questionId,
    );
    if (saved) return this.describe(question, saved.isCorrect);

    // Takes seconds, so nothing is locked in the meantime.
    const checked = await this.openAnswersService.check(question, {
      text: dto.text,
      recording,
    });
    const isCorrect = await this.saveOnce(
      userId,
      sessionId,
      question.id,
      checked.isCorrect,
    );
    return this.describe(
      question,
      isCorrect,
      // The same answer sent twice can be judged differently.
      isCorrect === checked.isCorrect ? checked.review : null,
    );
  }

  /** Gives the XP and the result. Safe to call again. */
  async finish(userId: string, sessionId: string, activityDate?: string) {
    const manager = this.dataSource.manager;
    const session = await manager.findOneBy(PlayLearnSession, {
      id: sessionId,
      userId,
    });
    if (!session) throw new NotFoundException('Session not found.');

    const [questions, answers] = await Promise.all([
      this.findQuestions(manager, session),
      manager.findBy(PlayLearnAnswer, { sessionId }),
    ]);
    const results = new Map(
      answers.map((answer) => [answer.questionId, answer.isCorrect]),
    );
    if (results.size < questions.length) {
      throw new BadRequestException('Answer every question first.');
    }
    const correctCount = answers.filter((answer) => answer.isCorrect).length;
    const passed = correctCount >= session.passMark;
    const xpEarned = correctCount * PLAY_LEARN_XP_PER_CORRECT;

    if (session.status === PlayLearnSessionStatus.IN_PROGRESS) {
      // First the XP: when it fails, the app can finish the session again.
      await this.rewardOnce(userId, sessionId, xpEarned, activityDate);
      await manager.update(
        PlayLearnSession,
        { id: sessionId, status: PlayLearnSessionStatus.IN_PROGRESS },
        {
          status: PlayLearnSessionStatus.COMPLETED,
          passed,
          completedAt: new Date(),
        },
      );
    }

    const [totals, milestoneCompleted] = await Promise.all([
      this.progressService.getTotals(userId, activityDate),
      this.progressService.isMilestoneCompleted(userId, session.milestoneId),
    ]);
    return {
      ...totals,
      id: session.id,
      milestoneId: session.milestoneId,
      skill: session.skill,
      passed,
      passMark: session.passMark,
      questionCount: questions.length,
      correctCount,
      xpEarned,
      milestoneCompleted,
      questions: questions.map((question) => {
        const isCorrect = results.get(question.id) === true;
        return {
          id: question.id,
          type: question.type,
          label: PLAY_LEARN_QUESTION_TYPES[question.type].label,
          isCorrect,
          xp: isCorrect ? PLAY_LEARN_XP_PER_CORRECT : 0,
        };
      }),
    };
  }

  private async findAsked(
    userId: string,
    sessionId: string,
    questionId: string,
  ) {
    const manager = this.dataSource.manager;
    const session = await manager.findOneBy(PlayLearnSession, {
      id: sessionId,
      userId,
    });
    if (!session) throw new NotFoundException('Session not found.');

    const question = session.questionIds.includes(questionId)
      ? await manager.findOne(PlayLearnQuestion, {
          where: { id: questionId },
          withDeleted: true,
        })
      : null;
    if (!question) {
      throw new BadRequestException('This question is not in the session.');
    }
    const saved = await manager.findOneBy(PlayLearnAnswer, {
      sessionId,
      questionId,
    });
    return { question, saved };
  }

  /** Returns the first result when the question is already answered. */
  private async saveOnce(
    userId: string,
    sessionId: string,
    questionId: string,
    isCorrect: boolean,
  ): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const session = await manager.findOne(PlayLearnSession, {
        where: { id: sessionId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) throw new NotFoundException('Session not found.');

      const saved = await manager.findOneBy(PlayLearnAnswer, {
        sessionId,
        questionId,
      });
      if (saved) return saved.isCorrect;
      if (session.status !== PlayLearnSessionStatus.IN_PROGRESS) {
        throw new ConflictException('This session is already finished.');
      }
      await manager.insert(PlayLearnAnswer, {
        sessionId,
        questionId,
        isCorrect,
      });
      return isCorrect;
    });
  }

  private describe(
    question: PlayLearnQuestion,
    isCorrect: boolean,
    review: PlayLearnReview | null = null,
  ) {
    const type = PLAY_LEARN_STUDENT_TYPES[question.type];
    return {
      questionId: question.id,
      isCorrect,
      xp: isCorrect ? PLAY_LEARN_XP_PER_CORRECT : 0,
      feedback: isCorrect
        ? question.correctFeedback
        : question.incorrectFeedback,
      solution: type.solution?.(question.content) ?? null,
      /** Only for a spoken or free written answer. */
      review,
    };
  }

  private async findOrCreate(
    manager: EntityManager,
    userId: string,
    milestoneId: string,
    skill: PlayLearnSkill,
  ): Promise<PlayLearnSession> {
    // Holds back a publish until the questions below are read.
    const trail = await manager.findOne(PlayLearnSkillTrail, {
      where: { milestoneId, skill },
      lock: { mode: 'pessimistic_read' },
    });
    if (!trail?.publishedAt || !trail.publishedPassMark) {
      throw new NotFoundException('Milestone not found.');
    }

    const unfinished = {
      userId,
      milestoneId,
      skill,
      status: PlayLearnSessionStatus.IN_PROGRESS,
    };
    const existing = await manager.findOneBy(PlayLearnSession, unfinished);
    if (existing?.publishedAt.getTime() === trail.publishedAt.getTime()) {
      return existing;
    }
    if (existing) await manager.delete(PlayLearnSession, { id: existing.id });

    const questions = await manager.find(PlayLearnQuestion, {
      select: { id: true },
      where: { milestoneId, skill, isPublished: true },
      order: { createdAt: 'ASC', id: 'ASC' },
      withDeleted: true,
    });
    // Two taps at the same time end up in the same session.
    await manager
      .createQueryBuilder()
      .insert()
      .into(PlayLearnSession)
      .values({
        ...unfinished,
        questionIds: questions.map((question) => question.id),
        passMark: trail.publishedPassMark,
        publishedAt: trail.publishedAt,
      })
      .orIgnore()
      .execute();
    return manager.findOneByOrFail(PlayLearnSession, unfinished);
  }

  /** In the order of the session, deleted ones included. */
  private async findQuestions(
    manager: EntityManager,
    session: PlayLearnSession,
  ): Promise<PlayLearnQuestion[]> {
    const questions = await manager.find(PlayLearnQuestion, {
      where: { id: In(session.questionIds) },
      withDeleted: true,
    });
    return questions.sort(
      (first, second) =>
        session.questionIds.indexOf(first.id) -
        session.questionIds.indexOf(second.id),
    );
  }

  /**
   * Two finishes at the same time can both try to save the same reward. The
   * second one tries again and then finds it already saved.
   */
  private async rewardOnce(
    userId: string,
    sessionId: string,
    xp: number,
    activityDate?: string,
  ): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.reward(userId, sessionId, xp, activityDate);
      } catch (error) {
        if (attempt === REWARD_ATTEMPTS || !isUniqueViolation(error)) {
          throw error;
        }
      }
    }
  }

  /** Every step here is counted only once per session. */
  private async reward(
    userId: string,
    sessionId: string,
    xp: number,
    clientActivityDate?: string,
  ): Promise<void> {
    if (xp > 0) {
      await this.scoringService.recordPlayLearnXp({
        userId,
        sessionId,
        xp,
        clientActivityDate,
      });
    }
    // Also updates the streak and its calendar.
    await this.dailyChallengesService.recordActivity(
      { id: userId },
      {
        activityType: LearningActivityType.PLAY_LEARN_COMPLETED,
        sourceId: sessionId,
        clientActivityDate,
        metadata: { dedupeAcrossDates: true },
      },
    );
    const streak = await this.streakService.getUserStreakSummary(
      userId,
      clientActivityDate,
    );
    await this.leaderboardXpService.awardXp({
      userId,
      sourceType: LeaderboardXpSourceType.OTHER,
      sourceReference: sessionId,
      idempotencyKey: `play-learn:${sessionId}:leaderboard-xp`,
      baseXp: xp,
      awardedXp: xp,
      multiplier: 1,
      streakDays: streak.currentDays,
    });
  }
}
