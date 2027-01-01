import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  IsNull,
  LessThanOrEqual,
  Repository,
} from 'typeorm';

import { GeminiLiveService } from '../../ai-tutor/gemini-live.service';
import { PaymentRequiredException } from '../../common/exceptions/payment-required.exception';
import { CEFR_QUESTION_TYPES } from '../constants/cefr-question-types.constant';
import {
  buildSpeakingExaminerPrompt,
  CEFR_AUDIO_UNCLEAR_MESSAGE,
  CEFR_RESULT_DISCLAIMER,
} from '../constants/cefr-test-prompts.constant';
import { SubmitCefrAnswerDto } from '../dto/cefr-test.dto';
import { CefrQuestion } from '../entities/cefr-question.entity';
import { CefrSpeakingQuestion } from '../entities/cefr-speaking-question.entity';
import { CefrTestAnswer } from '../entities/cefr-test-answer.entity';
import { CefrTest } from '../entities/cefr-test.entity';
import {
  CefrLevel,
  CefrQuestionStatus,
  CefrSkill,
  CefrTestStatus,
} from '../types/cefr-test.type';
import {
  CEFR_LEVELS,
  getFinalLevel,
  getRoundTwoLevel,
  getSkillLevel,
} from '../utils/cefr-level.util';
import {
  CefrQuestionAnswer,
  markCefrAnswer,
} from '../utils/cefr-question-content.util';
import { CefrAccessService } from './cefr-access.service';
import { CefrQuestionBankService } from './cefr-question-bank.service';
import { CefrFeedback, CefrScoringService } from './cefr-scoring.service';

const TOTAL_QUESTIONS = CEFR_QUESTION_TYPES.length;
const ROUND_ONE_PER_SKILL = 8;
const ROUND_ONE_TOTAL = ROUND_ONE_PER_SKILL * 2;
const SPEAKING_STEPS = 7;
const SPEAKING_MAX_SECONDS = 360;
const MAX_VOICE_SESSIONS = 5;
/** Unclear audio is retried until this many voice sessions were used. */
const MAX_UNCLEAR_SESSIONS = 3;
const RESUME_WINDOW_MS = 24 * 60 * 60 * 1000;

const typeName = new Map(CEFR_QUESTION_TYPES.map((s) => [s.type, s.name]));

@Injectable()
export class CefrTestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accessService: CefrAccessService,
    private readonly bankService: CefrQuestionBankService,
    private readonly scoringService: CefrScoringService,
    private readonly geminiService: GeminiLiveService,
    @InjectRepository(CefrTest)
    private readonly testRepository: Repository<CefrTest>,
    @InjectRepository(CefrTestAnswer)
    private readonly answerRepository: Repository<CefrTestAnswer>,
    @InjectRepository(CefrSpeakingQuestion)
    private readonly speakingRepository: Repository<CefrSpeakingQuestion>,
  ) {}

  async getAccess(userId: string) {
    const [limit, used, credits, active] = await Promise.all([
      this.accessService.getFreeTestLimit(),
      this.accessService.getTestsTaken(userId),
      this.accessService.getCredits(userId),
      this.testRepository.findOne({
        where: { userId, status: CefrTestStatus.IN_PROGRESS },
        order: { createdAt: 'DESC' },
      }),
    ]);
    const activeTestId = active && this.canResume(active) ? active.id : null;
    const freeTestsRemaining = Math.max(0, limit - used);
    return {
      freeTestLimit: limit,
      freeTestsRemaining,
      credits,
      availableTests: freeTestsRemaining + credits,
      activeTestId,
      canStart:
        activeTestId !== null || freeTestsRemaining > 0 || credits > 0,
    };
  }

  /**
   * Counts the test when it starts, so that nobody can take free speaking
   * sessions without end. An unfinished test can be resumed for 24 hours.
   */
  async startTest(userId: string) {
    const test = await this.dataSource.transaction(async (manager) => {
      await this.accessService.lockUser(userId, manager);
      const repository = manager.getRepository(CefrTest);
      const active = await repository.findOne({
        where: { userId, status: CefrTestStatus.IN_PROGRESS },
        order: { createdAt: 'DESC' },
      });
      if (active && this.canResume(active)) return active;

      await this.assertBankReady(manager);
      const charge = await this.accessService.takeTest(userId, manager);
      if (!charge) {
        throw new PaymentRequiredException(
          'You have no CEFR tests left. Buy credits to take another test.',
        );
      }
      if (active) {
        await repository.update(active.id, {
          status: CefrTestStatus.ABANDONED,
        });
      }
      return repository.save(
        repository.create({
          userId,
          status: CefrTestStatus.IN_PROGRESS,
          ...charge,
        }),
      );
    });
    return this.buildState(test);
  }

  /** Also finishes a step that an earlier request could not complete. */
  async getTest(userId: string, testId: string) {
    return this.advance(await this.requireTest(userId, testId));
  }

  async startSpeakingSession(userId: string, testId: string) {
    const test = await this.requireTest(userId, testId);
    this.assertInProgress(test);
    if (test.speakingLevel) {
      throw new ConflictException('The speaking part is already finished.');
    }
    const questions = await this.pickSpeakingQuestions();
    // The condition keeps parallel requests within the limit.
    const reserved = await this.testRepository.update(
      {
        id: test.id,
        status: CefrTestStatus.IN_PROGRESS,
        speakingLevel: IsNull(),
        voiceSessionsStarted: LessThanOrEqual(MAX_VOICE_SESSIONS - 1),
      },
      { voiceSessionsStarted: () => '"voiceSessionsStarted" + 1' },
    );
    if (!reserved.affected) {
      throw new ConflictException(
        'The speaking part was started too many times.',
      );
    }
    const credential = await this.openLiveSession(
      test.id,
      buildSpeakingExaminerPrompt(questions),
    );
    return {
      testId: test.id,
      provider: 'gemini_live',
      socketUrl: credential.socketUrl,
      token: credential.token,
      model: credential.model,
      setup: credential.setup,
      credentialExpiresAt: credential.expiresAt,
      maxSeconds: SPEAKING_MAX_SECONDS,
    };
  }

  async submitSpeaking(
    userId: string,
    testId: string,
    turns: Array<{ speaker: 'examiner' | 'student'; text: string }>,
  ) {
    const test = await this.requireTest(userId, testId);
    this.assertInProgress(test);
    if (test.speakingLevel) return this.advance(test);
    if (!test.voiceSessionsStarted) {
      throw new BadRequestException('Take the speaking part first.');
    }

    const lastTry = test.voiceSessionsStarted >= MAX_UNCLEAR_SESSIONS;
    const heardStudent = turns.some(
      (turn) => turn.speaker === 'student' && turn.text.trim(),
    );
    // Nothing heard can also mean a broken microphone, so ask again first.
    const score =
      heardStudent || lastTry
        ? await this.scoringService.scoreSpeaking(turns)
        : null;
    if (!score) {
      if (lastTry) await this.releaseUnclearTest(test);
      const current = await this.requireTest(userId, testId);
      return {
        ...(await this.buildState(current)),
        message: CEFR_AUDIO_UNCLEAR_MESSAGE,
      };
    }

    await this.dataSource.transaction(async (manager) => {
      const locked = await this.lockTest(test.id, manager);
      if (
        locked.speakingLevel ||
        locked.status !== CefrTestStatus.IN_PROGRESS
      ) {
        return;
      }
      locked.speakingLevel = score.level;
      locked.speakingScore = {
        ratings: score.ratings,
        strength: score.strength,
        improve: score.improve,
      };
      await manager.getRepository(CefrTest).save(locked);
      await this.assignRoundOne(locked, score.level, manager);
    });
    return this.getTest(userId, testId);
  }

  async submitAnswer(
    userId: string,
    testId: string,
    dto: SubmitCefrAnswerDto,
  ) {
    const test = await this.requireTest(userId, testId);
    this.assertInProgress(test);
    const row = await this.answerRepository.findOne({
      where: { testId: test.id, position: dto.position },
      relations: { question: true },
    });
    if (!row) throw new BadRequestException('This question is not open yet.');
    if (!row.answeredAt) {
      const response = { values: dto.values, text: dto.text?.trim() };
      // First answer wins, also when the same request arrives twice.
      await this.answerRepository.update(
        { id: row.id, answeredAt: IsNull() },
        {
          response: JSON.parse(JSON.stringify(response)),
          isCorrect: markCefrAnswer(
            row.question.answer as unknown as CefrQuestionAnswer,
            response,
          ),
          answeredAt: new Date(),
        },
      );
    }
    return this.advance(test);
  }

  private async openLiveSession(testId: string, systemInstruction: string) {
    try {
      return await this.geminiService.createEphemeralCredential({
        ttlSeconds: SPEAKING_MAX_SECONDS,
        systemInstruction,
        tools: [
          {
            functionDeclarations: [
              {
                name: 'show_question',
                description:
                  'Show the student which numbered question comes next. Call it just before asking that question.',
                parameters: {
                  type: 'OBJECT',
                  properties: {
                    number: {
                      type: 'INTEGER',
                      description: 'Number of the question, from 2 to 7.',
                    },
                  },
                  required: ['number'],
                },
              },
              {
                name: 'end_interview',
                description: 'Finish the speaking part of the level test.',
                parameters: {
                  type: 'OBJECT',
                  properties: {
                    questionsAsked: {
                      type: 'INTEGER',
                      description: 'Number of numbered questions asked.',
                    },
                  },
                  required: ['questionsAsked'],
                },
              },
            ],
          },
        ],
      });
    } catch (error) {
      // The student could not use this session, so do not count it.
      await this.testRepository.decrement(
        { id: testId },
        'voiceSessionsStarted',
        1,
      );
      throw error;
    }
  }

  /** Moves the test on when every open question has been answered. */
  private async advance(test: CefrTest) {
    if (test.status !== CefrTestStatus.IN_PROGRESS || !test.speakingLevel) {
      return this.buildState(test);
    }
    const answers = await this.loadAnswers(test.id);
    if (!answers.length || answers.some((answer) => !answer.answeredAt)) {
      return this.buildState(test, answers);
    }
    await this.gradeWrittenAnswers(answers);
    if (answers.length < TOTAL_QUESTIONS) {
      await this.assignRoundTwo(test, answers);
    } else {
      await this.completeTest(test, answers);
    }
    return this.buildState(await this.requireTest(test.userId, test.id));
  }

  private async gradeWrittenAnswers(answers: CefrTestAnswer[]): Promise<void> {
    const open = answers.filter((answer) => answer.isCorrect === null);
    if (!open.length) return;
    const grades = await this.scoringService.gradeWritten(
      open.map((row) => {
        const answer = row.question.answer as {
          sample: string;
          keyPoints: string[];
        };
        return {
          position: row.position,
          task:
            row.question.questionType === 25
              ? 'Summarise the source in 2 to 8 Italian words.'
              : 'Rewrite the source in the formal register (Lei).',
          source: row.question.content.source,
          sample: answer.sample,
          keyPoints: answer.keyPoints,
          studentAnswer: String(row.response?.text ?? ''),
        };
      }),
    );
    for (const row of open) {
      row.isCorrect = grades.get(row.position) ?? false;
      await this.answerRepository.update(row.id, { isCorrect: row.isCorrect });
    }
  }

  private async assignRoundOne(
    test: CefrTest,
    level: CefrLevel,
    manager: EntityManager,
  ): Promise<void> {
    const questions = [
      ...(await this.pickQuestions(
        test.userId,
        level,
        this.randomTypes(CefrSkill.GRAMMAR, []).slice(0, ROUND_ONE_PER_SKILL),
        manager,
      )),
      ...(await this.pickQuestions(
        test.userId,
        level,
        this.randomTypes(CefrSkill.VOCABULARY, []).slice(
          0,
          ROUND_ONE_PER_SKILL,
        ),
        manager,
      )),
    ];
    await this.saveRound(test.id, 1, 1, questions, manager);
  }

  private async assignRoundTwo(
    test: CefrTest,
    answers: CefrTestAnswer[],
  ): Promise<void> {
    const settings = await this.accessService.getSettings();
    await this.dataSource.transaction(async (manager) => {
      await this.lockTest(test.id, manager);
      const assigned = await manager
        .getRepository(CefrTestAnswer)
        .count({ where: { testId: test.id } });
      if (assigned > ROUND_ONE_TOTAL) return;

      const usedTypes = answers.map((answer) => answer.question.questionType);
      const questions: string[] = [];
      for (const skill of [CefrSkill.GRAMMAR, CefrSkill.VOCABULARY]) {
        const level = getRoundTwoLevel(
          test.speakingLevel as CefrLevel,
          this.countCorrect(answers, skill, 1),
          settings,
        );
        questions.push(
          ...(await this.pickQuestions(
            test.userId,
            level,
            this.randomTypes(skill, usedTypes),
            manager,
          )),
        );
      }
      await this.saveRound(test.id, 2, ROUND_ONE_TOTAL + 1, questions, manager);
    });
  }

  private async completeTest(
    test: CefrTest,
    answers: CefrTestAnswer[],
  ): Promise<void> {
    const settings = await this.accessService.getSettings();
    const speakingLevel = test.speakingLevel as CefrLevel;
    const roundOne = (skill: CefrSkill) => this.countCorrect(answers, skill, 1);
    const skillLevel = (skill: CefrSkill) =>
      getSkillLevel(
        speakingLevel,
        roundOne(skill),
        this.countCorrect(answers, skill, 2),
        settings,
      );
    const grammarLevel = skillLevel(CefrSkill.GRAMMAR);
    const vocabularyLevel = skillLevel(CefrSkill.VOCABULARY);
    const finalLevel = getFinalLevel(
      speakingLevel,
      vocabularyLevel,
      grammarLevel,
    );
    const feedback = await this.scoringService.writeFeedback({
      finalLevel,
      speakingLevel,
      vocabularyLevel,
      grammarLevel,
      speakingStrength: String(test.speakingScore?.strength ?? ''),
      speakingImprove: String(test.speakingScore?.improve ?? ''),
      missed: answers
        .filter((answer) => !answer.isCorrect)
        .map(({ question }) => ({
          skill: question.skill,
          type: typeName.get(question.questionType) ?? '',
          question: question.content,
          answer: question.answer,
        })),
    });

    const completed = await this.dataSource.transaction(async (manager) => {
      const locked = await this.lockTest(test.id, manager);
      if (locked.status !== CefrTestStatus.IN_PROGRESS) return false;
      const completedAt = new Date();
      Object.assign(locked, {
        status: CefrTestStatus.COMPLETED,
        grammarLevel,
        vocabularyLevel,
        finalLevel,
        feedback: { ...feedback },
        completedAt,
      });
      await manager.getRepository(CefrTest).save(locked);
      await this.accessService.saveLatestResult(
        test.userId,
        {
          speakingLevel,
          vocabularyLevel,
          grammarLevel,
          finalLevel,
          summary: feedback.nextStep,
          strengths: [
            feedback.speaking.strength,
            feedback.vocabulary.strength,
            feedback.grammar.strength,
          ],
          focusAreas: [
            feedback.speaking.improve,
            feedback.vocabulary.improve,
            feedback.grammar.improve,
          ],
          completedAt,
        },
        manager,
      );
      return true;
    });
    if (completed) {
      this.bankService.addQuestionsInBackground([
        speakingLevel,
        getRoundTwoLevel(speakingLevel, roundOne(CefrSkill.GRAMMAR), settings),
        getRoundTwoLevel(
          speakingLevel,
          roundOne(CefrSkill.VOCABULARY),
          settings,
        ),
      ]);
    }
  }

  /** Ends a test that never got clear audio and gives the test back. */
  private async releaseUnclearTest(test: CefrTest): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.accessService.lockUser(test.userId, manager);
      const locked = await this.lockTest(test.id, manager);
      if (
        locked.speakingLevel ||
        locked.status !== CefrTestStatus.IN_PROGRESS
      ) {
        return;
      }
      await manager
        .getRepository(CefrTest)
        .update(test.id, { status: CefrTestStatus.ABANDONED });
      await this.accessService.returnTest(
        test.userId,
        locked,
        manager,
      );
    });
  }

  /**
   * One random question per type. Prefers the wanted level, then questions
   * this student has not seen. Uses the nearest level when a type is empty.
   */
  private async pickQuestions(
    userId: string,
    level: CefrLevel,
    types: number[],
    manager: EntityManager,
  ): Promise<string[]> {
    const rows: Array<{ id: string }> = await manager.query(
      `
        SELECT DISTINCT ON (q."questionType") q."id"
        FROM "cefr_questions" q
        LEFT JOIN (
          SELECT DISTINCT a."questionId"
          FROM "cefr_test_answers" a
          INNER JOIN "cefr_tests" t ON t."id" = a."testId"
          WHERE t."userId" = $1
        ) seen ON seen."questionId" = q."id"
        WHERE q."status" = $2 AND q."questionType" = ANY($3::int[])
        ORDER BY
          q."questionType",
          ABS(array_position($4::text[], q."level"::text) - $5::int),
          (seen."questionId" IS NOT NULL),
          random()
      `,
      [
        userId,
        CefrQuestionStatus.ACTIVE,
        types,
        [...CEFR_LEVELS],
        CEFR_LEVELS.indexOf(level) + 1,
      ],
    );
    if (rows.length !== types.length) this.throwBankNotReady();
    return rows.map((row) => row.id);
  }

  private async saveRound(
    testId: string,
    round: number,
    firstPosition: number,
    questionIds: string[],
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(CefrTestAnswer).insert(
      this.shuffle(questionIds).map((questionId, index) => ({
        testId,
        questionId,
        round,
        position: firstPosition + index,
      })),
    );
  }

  private async pickSpeakingQuestions() {
    await this.bankService.ensureSpeakingQuestions();
    const active = await this.speakingRepository.find({
      where: { isActive: true },
    });
    return Array.from({ length: SPEAKING_STEPS }, (_, index) => {
      const choices = active.filter((entry) => entry.step === index + 1);
      if (!choices.length) {
        throw new ServiceUnavailableException(
          'The speaking part is not ready yet.',
        );
      }
      return this.shuffle(choices)[0];
    });
  }

  private async assertBankReady(manager: EntityManager): Promise<void> {
    const row = await manager
      .getRepository(CefrQuestion)
      .createQueryBuilder('question')
      .select('COUNT(DISTINCT question.questionType)', 'types')
      .where('question.status = :status', {
        status: CefrQuestionStatus.ACTIVE,
      })
      .getRawOne<{ types: string }>();
    if (Number(row?.types ?? 0) < TOTAL_QUESTIONS) this.throwBankNotReady();
  }

  private async buildState(test: CefrTest, loaded?: CefrTestAnswer[]) {
    const answers = loaded ?? (await this.loadAnswers(test.id));
    const inProgress = test.status === CefrTestStatus.IN_PROGRESS;
    return {
      id: test.id,
      status: test.status,
      stage: !inProgress
        ? test.status
        : test.speakingLevel
          ? 'questions'
          : 'speaking',
      totalQuestions: TOTAL_QUESTIONS,
      answeredQuestions: answers.filter((answer) => answer.answeredAt).length,
      // Never add the level, the answer or the mark here.
      questions: inProgress
        ? answers
            .filter((answer) => !answer.answeredAt)
            .map((answer) => ({
              position: answer.position,
              type: answer.question.questionType,
              content: answer.question.content,
            }))
        : [],
      result:
        test.status === CefrTestStatus.COMPLETED
          ? this.buildResult(test, answers)
          : null,
      message: null as string | null,
    };
  }

  private buildResult(test: CefrTest, answers: CefrTestAnswer[]) {
    const feedback = test.feedback as unknown as CefrFeedback;
    const score = (skill: CefrSkill) => ({
      correct:
        this.countCorrect(answers, skill, 1) +
        this.countCorrect(answers, skill, 2),
      total: answers.filter((answer) => answer.question.skill === skill).length,
    });
    return {
      finalLevel: test.finalLevel,
      speaking: { level: test.speakingLevel, ...feedback.speaking },
      vocabulary: {
        level: test.vocabularyLevel,
        ...score(CefrSkill.VOCABULARY),
        ...feedback.vocabulary,
      },
      grammar: {
        level: test.grammarLevel,
        ...score(CefrSkill.GRAMMAR),
        ...feedback.grammar,
      },
      nextStep: feedback.nextStep,
      disclaimer: CEFR_RESULT_DISCLAIMER,
      completedAt: test.completedAt,
    };
  }

  private loadAnswers(testId: string): Promise<CefrTestAnswer[]> {
    return this.answerRepository.find({
      where: { testId },
      relations: { question: true },
      order: { position: 'ASC' },
    });
  }

  private async requireTest(userId: string, testId: string): Promise<CefrTest> {
    const test = await this.testRepository.findOne({
      where: { id: testId, userId },
    });
    if (!test) throw new NotFoundException('CEFR test not found.');
    return test;
  }

  private lockTest(testId: string, manager: EntityManager): Promise<CefrTest> {
    return manager.getRepository(CefrTest).findOneOrFail({
      where: { id: testId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private assertInProgress(test: CefrTest): void {
    if (test.status !== CefrTestStatus.IN_PROGRESS) {
      throw new ConflictException('This CEFR test is already closed.');
    }
  }

  private canResume(test: CefrTest): boolean {
    // Nothing was used yet, so a paid or free test must not expire.
    if (test.voiceSessionsStarted === 0) return true;
    return (
      Date.now() - test.createdAt.getTime() < RESUME_WINDOW_MS &&
      (test.speakingLevel !== null ||
        test.voiceSessionsStarted < MAX_VOICE_SESSIONS)
    );
  }

  private countCorrect(
    answers: CefrTestAnswer[],
    skill: CefrSkill,
    round: number,
  ): number {
    return answers.filter(
      (answer) =>
        answer.isCorrect === true &&
        answer.round === round &&
        answer.question.skill === skill,
    ).length;
  }

  private randomTypes(skill: CefrSkill, except: number[]): number[] {
    return this.shuffle(
      CEFR_QUESTION_TYPES.filter(
        (spec) => spec.skill === skill && !except.includes(spec.type),
      ).map((spec) => spec.type),
    );
  }

  private shuffle<T>(values: T[]): T[] {
    return values
      .map((value) => ({ value, order: Math.random() }))
      .sort((a, b) => a.order - b.order)
      .map((entry) => entry.value);
  }

  private throwBankNotReady(): never {
    throw new ServiceUnavailableException(
      'The CEFR questions are not ready yet. Please try again later.',
    );
  }
}
