import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';

import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import { CilsQuestionSet } from '../entities/cils-question-set.entity';
import {
  CILS_PARTS,
  CILS_SKILL_ORDER,
  CilsSetStatus,
  CilsSkill,
} from '../types/cils-exam.type';
import { getSpeakingSeconds } from '../utils/cils-timeline.util';

const PART_COUNT = CILS_SKILL_ORDER.length * CILS_PARTS.length;

/** Chooses the questions of an exam. */
@Injectable()
export class CilsExamPaperService {
  async createExam(userId: string, manager: EntityManager): Promise<CilsExam> {
    const sets = await this.pickSets(userId, manager);
    const monologue = sets.find(
      (set) => set.skill === CilsSkill.SPEAKING && set.part === 2,
    );
    if (sets.length < PART_COUNT || !monologue) {
      throw new ServiceUnavailableException(
        'The CILS exam is not ready yet. Please try again later.',
      );
    }

    const exams = manager.getRepository(CilsExam);
    const exam = await exams.save(
      exams.create({
        userId,
        speakingSeconds: getSpeakingSeconds(monologue.content),
        startsAt: null,
        endsAt: null,
        startedAt: null,
        finishedAt: null,
        resultAt: null,
        creditReturnedAt: null,
      }),
    );
    const parts = manager.getRepository(CilsExamPart);
    await parts.save(
      sets.map(({ id, skill, part, content }) =>
        parts.create({
          examId: exam.id,
          skill,
          part,
          questionSetId: id,
          content,
        }),
      ),
    );
    return exam;
  }

  /** False when the admin changed or removed a set since it was chosen. */
  async isUpToDate(exam: CilsExam, manager: EntityManager): Promise<boolean> {
    const parts = await manager.getRepository(CilsExamPart).find({
      where: { examId: exam.id },
      select: { questionSetId: true },
    });
    const sets = await manager.getRepository(CilsQuestionSet).findBy({
      id: In(parts.map((part) => part.questionSetId)),
      status: CilsSetStatus.PUBLISHED,
    });
    return (
      sets.length === PART_COUNT &&
      sets.every((set) => set.updatedAt <= exam.createdAt)
    );
  }

  /**
   * One random published set for every part. Sets the student has not had yet
   * come first; after that all of them can come again.
   */
  private async pickSets(
    userId: string,
    manager: EntityManager,
  ): Promise<CilsQuestionSet[]> {
    const picked = await manager.query<{ id: string }[]>(
      `SELECT DISTINCT ON (bank."skill", bank."part") bank."id"
       FROM "cils_question_sets" bank
       WHERE bank."status" = $1 AND bank."deletedAt" IS NULL
       ORDER BY bank."skill", bank."part",
         EXISTS (
           SELECT 1
           FROM "cils_exam_parts" given
           JOIN "cils_exams" exam ON exam."id" = given."examId"
           WHERE exam."userId" = $2 AND given."questionSetId" = bank."id"
         ),
         random()`,
      [CilsSetStatus.PUBLISHED, userId],
    );
    return manager
      .getRepository(CilsQuestionSet)
      .findBy({ id: In(picked.map((row) => row.id)) });
  }
}
