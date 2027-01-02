import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';

import { PaymentRequiredException } from '../../common/exceptions/payment-required.exception';
import {
  countCredits,
  returnCredit,
  takeCredit,
} from '../../exam-credits/utils/credit-grant.util';
import { CilsCreditGrant } from '../entities/cils-credit-grant.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import { CilsChargeSource, CilsExamStatus } from '../types/cils-exam.type';
import { CilsSettingsService } from './cils-settings.service';

const NO_CREDIT_MESSAGE =
  'You have no CILS exam credit left. Buy one to take the exam.';

/** Free exams and bought credits. One credit is one full exam. */
@Injectable()
export class CilsAccessService {
  constructor(
    @InjectRepository(CilsExam)
    private readonly examRepository: Repository<CilsExam>,
    private readonly settingsService: CilsSettingsService,
  ) {}

  /** What the app shows before an exam. */
  async getAccess(userId: string) {
    const { manager } = this.examRepository;
    const [free, credits, active] = await Promise.all([
      this.getFreeExams(userId, manager),
      countCredits(CilsCreditGrant, userId, manager),
      this.examRepository.findOneBy({
        userId,
        status: CilsExamStatus.IN_PROGRESS,
      }),
    ]);
    const availableTests = free.remaining + credits;
    return {
      freeTestLimit: free.limit,
      freeTestsRemaining: free.remaining,
      credits,
      availableTests,
      activeExamId: active?.id ?? null,
      canStart: active !== null || availableTests > 0,
    };
  }

  /** Stops a student who could not start the exam anyway. */
  async assertCanStart(userId: string, manager: EntityManager): Promise<void> {
    const { remaining } = await this.getFreeExams(userId, manager);
    if (remaining > 0) return;
    if (!(await countCredits(CilsCreditGrant, userId, manager))) {
      throw new PaymentRequiredException(NO_CREDIT_MESSAGE);
    }
  }

  /**
   * Uses a free exam first, then one credit. The caller holds the lock of the
   * exam and saves it. A student has only one open exam, so this never runs
   * twice at the same time.
   */
  async charge(exam: CilsExam, manager: EntityManager): Promise<void> {
    const { remaining } = await this.getFreeExams(exam.userId, manager);
    if (remaining > 0) {
      exam.chargeSource = CilsChargeSource.FREE;
      return;
    }
    const grantId = await takeCredit(CilsCreditGrant, exam.userId, manager);
    if (!grantId) throw new PaymentRequiredException(NO_CREDIT_MESSAGE);
    exam.chargeSource = CilsChargeSource.CREDIT;
    exam.creditGrantId = grantId;
  }

  /** Gives back what the exam used, once. The caller saves the exam. */
  async giveBack(
    exam: CilsExam,
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    if (!exam.chargeSource || exam.creditReturnedAt) return;
    if (exam.creditGrantId) {
      await returnCredit(CilsCreditGrant, exam.creditGrantId, manager);
    }
    exam.creditReturnedAt = now;
  }

  private async getFreeExams(userId: string, manager: EntityManager) {
    const { freeTestsEnabled, freeTestLimit } =
      await this.settingsService.getSettings(manager);
    const limit = freeTestsEnabled ? freeTestLimit : 0;
    const used = await manager.getRepository(CilsExam).countBy({
      userId,
      chargeSource: CilsChargeSource.FREE,
      creditReturnedAt: IsNull(),
    });
    return { limit, remaining: Math.max(0, limit - used) };
  }
}
