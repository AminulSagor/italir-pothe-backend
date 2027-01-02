import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import {
  CILS_SKILL_ORDER,
  CilsExamStatus,
  type CilsModuleScores,
  CilsSkill,
} from '../types/cils-exam.type';
import { getExamResult, getModuleScore } from '../utils/cils-score.util';
import { CilsMarkingService } from './cils-marking.service';

/** Small, because the recordings are in memory while the AI listens. */
const BATCH_SIZE = 2;
/** A server that stops while marking frees its exams after this time. */
const CLAIM_MS = 15 * 60 * 1000;
const MAX_RETRY_MINUTES = 60;

const isAiPart = (part: CilsExamPart): boolean =>
  part.skill === CilsSkill.WRITING || part.skill === CilsSkill.SPEAKING;

/** Marks finished exams in the background. */
@Injectable()
export class CilsGradingService {
  private readonly logger = new Logger(CilsGradingService.name);
  private isRunning = false;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(CilsExam)
    private readonly examRepository: Repository<CilsExam>,
    @InjectRepository(CilsExamPart)
    private readonly partRepository: Repository<CilsExamPart>,
    private readonly markingService: CilsMarkingService,
  ) {}

  @Cron('35 * * * * *', { name: 'cils-grading' })
  async gradeDueExams(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      let exams = await this.claimDueExams();
      while (exams.length) {
        await Promise.all(exams.map((exam) => this.grade(exam)));
        exams = await this.claimDueExams();
      }
    } catch (error) {
      this.logger.error(
        'CILS exams could not be marked.',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.isRunning = false;
    }
  }

  /** Two servers never mark the same exam. */
  private async claimDueExams(): Promise<CilsExam[]> {
    return this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const exams = await manager
        .getRepository(CilsExam)
        .createQueryBuilder('exam')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .where('exam.status = :status', { status: CilsExamStatus.GRADING })
        .andWhere('exam.gradeAt <= :now', { now })
        .orderBy('exam.gradeAt', 'ASC')
        .limit(BATCH_SIZE)
        .getMany();
      for (const exam of exams) {
        exam.gradingAttempts += 1;
        exam.gradeAt = new Date(now.getTime() + CLAIM_MS);
      }
      return manager.getRepository(CilsExam).save(exams);
    });
  }

  private async grade(exam: CilsExam): Promise<void> {
    try {
      const parts = await this.partRepository.findBy({ examId: exam.id });
      await this.markOpenParts(parts);
      await this.explainAnswers(parts);
      const moduleScores = this.addModules(parts);
      const { total, passed } = getExamResult(moduleScores);
      await this.examRepository.update(
        { id: exam.id, status: CilsExamStatus.GRADING },
        {
          status: CilsExamStatus.GRADED,
          moduleScores,
          totalScore: total,
          passed,
          gradeAt: null,
        },
      );
    } catch (error) {
      await this.tryLater(exam, error);
    }
  }

  /** Every mark is saved at once, so a new try asks only for the rest. */
  private async markOpenParts(parts: CilsExamPart[]): Promise<void> {
    const results = await Promise.allSettled(
      parts
        .filter((part) => isAiPart(part) && part.feedback === null)
        .map(async (part) => {
          Object.assign(part, await this.markingService.mark(part));
          await this.partRepository.update(part.id, {
            score: part.score,
            feedback: part.feedback,
          });
        }),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  private async explainAnswers(parts: CilsExamPart[]): Promise<void> {
    const feedback = await this.markingService.explain(
      parts.filter((part) => !isAiPart(part)),
    );
    for (const [id, text] of feedback) {
      await this.partRepository.update(id, { feedback: text });
    }
  }

  private addModules(parts: CilsExamPart[]): CilsModuleScores {
    const scoreOf = (skill: CilsSkill, number: number): number => {
      const score = parts.find(
        (part) => part.skill === skill && part.part === number,
      )?.score;
      if (score === null || score === undefined) {
        throw new Error(`${skill} part ${number} has no mark.`);
      }
      return score;
    };
    return Object.fromEntries(
      CILS_SKILL_ORDER.map((skill) => [
        skill,
        getModuleScore([scoreOf(skill, 1), scoreOf(skill, 2)]),
      ]),
    ) as CilsModuleScores;
  }

  /** After 2, 4, 8... minutes, and then every hour until it works. */
  private async tryLater(exam: CilsExam, error: unknown): Promise<void> {
    const minutes = Math.min(MAX_RETRY_MINUTES, 2 ** exam.gradingAttempts);
    this.logger.warn(
      `CILS exam ${exam.id} could not be marked (try ${exam.gradingAttempts}), next try in ${minutes} minutes: ${error instanceof Error ? error.message : String(error)}`,
    );
    await this.examRepository.update(
      { id: exam.id, status: CilsExamStatus.GRADING },
      { gradeAt: new Date(Date.now() + minutes * 60_000) },
    );
  }
}
