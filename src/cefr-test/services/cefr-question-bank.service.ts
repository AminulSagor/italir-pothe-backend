import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';

import { GeminiLiveService } from '../../ai-tutor/gemini-live.service';
import {
  buildQuestionCheckerPrompt,
  buildQuestionWriterPrompt,
} from '../constants/cefr-prompts.constant';
import {
  CEFR_QUESTION_TYPES,
  CefrQuestionTypeSpec,
} from '../constants/cefr-question-types.constant';
import { CEFR_STARTER_SPEAKING_QUESTIONS } from '../constants/cefr-speaking-questions.constant';
import { CefrQuestion } from '../entities/cefr-question.entity';
import { CefrSpeakingQuestion } from '../entities/cefr-speaking-question.entity';
import { CefrLevel, CefrQuestionStatus } from '../types/cefr-test.type';
import {
  asJson,
  CefrQuestionAnswer,
  createCefrQuestion,
  hashCefrQuestion,
  InvalidCefrQuestionError,
  reconcileCefrAnswer,
} from '../utils/cefr-question-content.util';
import { CefrAccessService } from './cefr-access.service';

const LEVELS = Object.values(CefrLevel);
const MAX_BATCH_SIZE = 10;
const AI_TIMEOUT_MS = 120_000;
const STARTER_QUESTIONS_PER_LEVEL = 100;
/** Hard stop, so rejected questions can never keep the starter spending. */
const STARTER_MAX_BATCHES_PER_LEVEL = 30;
const STARTER_MAX_EMPTY_BATCHES = 5;

interface DraftQuestion {
  spec: CefrQuestionTypeSpec;
  content: Record<string, unknown>;
  answer: CefrQuestionAnswer;
}

/** The AI sometimes sends the bare list instead of { key: list }. */
const readList = (
  response: Record<string, unknown>,
  key: string,
): unknown[] => {
  const list: unknown = Array.isArray(response) ? response : response[key];
  return Array.isArray(list) ? list : [];
};

@Injectable()
export class CefrQuestionBankService {
  private readonly logger = new Logger(CefrQuestionBankService.name);
  private starterRunning = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly geminiService: GeminiLiveService,
    private readonly accessService: CefrAccessService,
    @InjectRepository(CefrQuestion)
    private readonly questionRepository: Repository<CefrQuestion>,
    @InjectRepository(CefrSpeakingQuestion)
    private readonly speakingRepository: Repository<CefrSpeakingQuestion>,
  ) {}

  /** Railway switch. Only stops new questions; speaking and scoring go on. */
  get generationEnabled(): boolean {
    return (
      this.configService
        .get<string>('CEFR_AI_QUESTION_GENERATION_ENABLED')
        ?.trim()
        .toLowerCase() === 'true'
    );
  }

  async getStock() {
    const rows = await this.countActiveQuestions();
    const settings = await this.accessService.getSettings();
    return {
      generationEnabled: this.generationEnabled,
      starterRunning: this.starterRunning,
      total: rows.reduce((sum, row) => sum + row.count, 0),
      questionBankTarget: settings.questionBankTarget,
      minimumQuestionsPerLevel: settings.minimumQuestionsPerLevel,
      levels: LEVELS.map((level) => {
        const levelRows = rows.filter((row) => row.level === level);
        return {
          level,
          total: levelRows.reduce((sum, row) => sum + row.count, 0),
          types: CEFR_QUESTION_TYPES.map(({ type, name }) => ({
            type,
            name,
            count: levelRows.find((row) => row.type === type)?.count ?? 0,
          })),
        };
      }),
    };
  }

  /**
   * Called when a test ends. Shares the new questions between the levels used
   * in that test and never makes the student wait.
   */
  addQuestionsInBackground(levels: CefrLevel[]): void {
    void this.addQuestionsAfterTest([...new Set(levels)]).catch((error) =>
      this.logFailure('cefr_background_questions_failed', error),
    );
  }

  /** Fills every level up to 100 questions. Safe to start again. */
  startStarterBank(): { started: boolean; reason: string | null } {
    if (!this.generationEnabled) {
      return { started: false, reason: 'AI question generation is off' };
    }
    if (this.starterRunning) {
      return { started: false, reason: 'Already running' };
    }
    this.starterRunning = true;
    void this.fillStarterBank()
      .catch((error) => this.logFailure('cefr_starter_failed', error))
      .finally(() => {
        this.starterRunning = false;
      });
    return { started: true, reason: null };
  }

  async ensureSpeakingQuestions(): Promise<void> {
    await this.speakingRepository
      .createQueryBuilder()
      .insert()
      .values(CEFR_STARTER_SPEAKING_QUESTIONS)
      .orIgnore()
      .execute();
  }

  private async addQuestionsAfterTest(levels: CefrLevel[]): Promise<void> {
    if (!levels.length || !this.generationEnabled) return;
    const { newQuestionsPerTest } = await this.accessService.getSettings();
    for (const [index, level] of levels.entries()) {
      const share =
        Math.floor(newQuestionsPerTest / levels.length) +
        (index < newQuestionsPerTest % levels.length ? 1 : 0);
      await this.addQuestions(level, share);
    }
  }

  private async fillStarterBank(): Promise<void> {
    await this.ensureSpeakingQuestions();
    for (const level of LEVELS) {
      let emptyBatches = 0;
      for (let batch = 0; batch < STARTER_MAX_BATCHES_PER_LEVEL; batch += 1) {
        const stock = await this.questionRepository.count({
          where: { level, status: CefrQuestionStatus.ACTIVE },
        });
        const missing = STARTER_QUESTIONS_PER_LEVEL - stock;
        if (missing <= 0) break;
        let added = 0;
        try {
          added = await this.addQuestions(level, missing);
        } catch (error) {
          this.logFailure('cefr_starter_batch_failed', error);
        }
        emptyBatches = added ? 0 : emptyBatches + 1;
        if (emptyBatches >= STARTER_MAX_EMPTY_BATCHES) {
          this.logger.warn(`CEFR starter gave up on level ${level}`);
          break;
        }
      }
    }
  }

  /** One batch: AI writes, a second AI call checks, good ones are saved. */
  private async addQuestions(
    level: CefrLevel,
    requested: number,
  ): Promise<number> {
    if (!this.generationEnabled) return 0;
    const counts = await this.countActiveQuestions();
    const allowed = await this.getAllowance(level, counts);
    const size = Math.min(requested, allowed, MAX_BATCH_SIZE);
    if (size <= 0) return 0;

    const specs = this.chooseTypes(level, size, counts);
    const drafts = await this.writeQuestions(level, specs);
    const accepted = drafts.length
      ? await this.checkQuestions(level, drafts)
      : [];
    const added = await this.saveQuestions(level, accepted);
    this.logger.log(
      JSON.stringify({
        event: 'cefr_questions_added',
        level,
        requested: size,
        usable: drafts.length,
        accepted: accepted.length,
        added,
      }),
    );
    return added;
  }

  /**
   * New questions stop at the bank target. After that, only a level that is
   * still below its minimum may grow, up to that minimum.
   */
  private async getAllowance(
    level: CefrLevel,
    counts: Array<{ level: CefrLevel; count: number }>,
  ): Promise<number> {
    const settings = await this.accessService.getSettings();
    const sum = (rows: Array<{ count: number }>) =>
      rows.reduce((total, row) => total + row.count, 0);
    return Math.max(
      0,
      settings.questionBankTarget - sum(counts),
      settings.minimumQuestionsPerLevel -
        sum(counts.filter((row) => row.level === level)),
    );
  }

  /**
   * Half of the batch goes to the emptiest types. The rest is random, so a
   * type that is hard to write at this level cannot block all the others.
   */
  private chooseTypes(
    level: CefrLevel,
    size: number,
    counts: Array<{ level: CefrLevel; type: number; count: number }>,
  ): CefrQuestionTypeSpec[] {
    const ranked = CEFR_QUESTION_TYPES.map((spec) => ({
      spec,
      order: Math.random(),
      count:
        counts.find((row) => row.level === level && row.type === spec.type)
          ?.count ?? 0,
    })).sort((a, b) => a.count - b.count || a.order - b.order);
    const emptiest = ranked.splice(0, Math.ceil(size / 2));
    const others = ranked
      .sort((a, b) => a.order - b.order)
      .slice(0, size - emptiest.length);
    return [...emptiest, ...others].map((entry) => entry.spec);
  }

  private async writeQuestions(
    level: CefrLevel,
    specs: CefrQuestionTypeSpec[],
  ): Promise<DraftQuestion[]> {
    const existing = await this.questionRepository.find({
      select: { id: true, content: true },
      where: { level, questionType: In(specs.map((spec) => spec.type)) },
      order: { createdAt: 'DESC' },
      take: 40,
    });
    const response = await this.geminiService.generateJson(
      buildQuestionWriterPrompt({
        level,
        specs,
        existing: existing.map((question) =>
          JSON.stringify(question.content).slice(0, 220),
        ),
      }),
      {
        operation: 'cefr_question_writer',
        temperature: 0.9,
        timeoutMs: AI_TIMEOUT_MS,
      },
    );
    const items = readList(response, 'questions');
    return items.slice(0, specs.length).flatMap((item): DraftQuestion[] => {
      try {
        const raw = asJson(item);
        const spec = specs.find((entry) => entry.type === Number(raw.type));
        if (!spec) return [];
        return [
          {
            spec,
            ...createCefrQuestion(
              spec.type,
              asJson(raw.content),
              asJson(raw.answer),
            ),
          },
        ];
      } catch (error) {
        if (error instanceof InvalidCefrQuestionError) return [];
        throw error;
      }
    });
  }

  private async checkQuestions(
    level: CefrLevel,
    drafts: DraftQuestion[],
  ): Promise<DraftQuestion[]> {
    const response = await this.geminiService.generateJson(
      buildQuestionCheckerPrompt({
        level,
        questions: drafts.map(({ spec, content }, index) => ({
          index,
          spec,
          content,
        })),
      }),
      {
        operation: 'cefr_question_checker',
        temperature: 0.1,
        timeoutMs: AI_TIMEOUT_MS,
      },
    );
    const results = readList(response, 'results').filter(
      (entry): entry is Record<string, unknown> =>
        !!entry && typeof entry === 'object' && !Array.isArray(entry),
    );
    return drafts.flatMap((draft, index) => {
      const result = results.find((entry) => entry.index === index);
      if (
        !result ||
        result.italianOk !== true ||
        result.englishOk !== true ||
        result.answerGivenAway !== false ||
        result.realLevel !== level
      ) {
        return [];
      }
      // Tiles list every valid order and written answers are open, so only
      // the other types must have no second answer.
      const others = result.otherPossibleAnswers;
      if (
        'values' in draft.answer &&
        (!Array.isArray(others) || others.length > 0)
      ) {
        return [];
      }
      const checkerAnswer = result.answer;
      if (!checkerAnswer || typeof checkerAnswer !== 'object') return [];
      const answer = reconcileCefrAnswer(
        draft.content,
        draft.answer,
        checkerAnswer as Record<string, unknown>,
      );
      return answer ? [{ ...draft, answer }] : [];
    });
  }

  private async saveQuestions(
    level: CefrLevel,
    questions: DraftQuestion[],
  ): Promise<number> {
    if (!questions.length) return 0;
    const rows = questions.map(({ spec, content, answer }) => ({
      level,
      questionType: spec.type,
      skill: spec.skill,
      content,
      answer,
      contentHash: hashCefrQuestion(spec.type, content),
      status: CefrQuestionStatus.ACTIVE,
    }));
    const result = await this.questionRepository
      .createQueryBuilder()
      .insert()
      .values(rows as unknown as QueryDeepPartialEntity<CefrQuestion>[])
      .orIgnore()
      .returning('id')
      .execute();
    return Array.isArray(result.raw) ? result.raw.length : 0;
  }

  private async countActiveQuestions() {
    const rows = await this.questionRepository
      .createQueryBuilder('question')
      .select('question.level', 'level')
      .addSelect('question.questionType', 'type')
      .addSelect('COUNT(*)', 'count')
      .where('question.status = :status', {
        status: CefrQuestionStatus.ACTIVE,
      })
      .groupBy('question.level')
      .addGroupBy('question.questionType')
      .getRawMany<{ level: CefrLevel; type: number; count: string }>();
    return rows.map((row) => ({
      level: row.level,
      type: Number(row.type),
      count: Number(row.count),
    }));
  }

  private logFailure(event: string, error: unknown): void {
    this.logger.error(
      JSON.stringify({
        event,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}
