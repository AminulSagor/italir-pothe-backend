import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, MoreThan, Repository } from 'typeorm';

import { AiTutorLearnerProfile } from '../../ai-tutor/entities/ai-tutor-learner-profile.entity';
import { CefrCreditGrant } from '../entities/cefr-credit-grant.entity';
import { CefrSettings } from '../entities/cefr-settings.entity';
import { CefrUserState } from '../entities/cefr-user-state.entity';
import { CefrTestChargeSource } from '../types/cefr-test.type';

const DEFAULT_SETTING_KEY = 'default';

export interface CefrTestCharge {
  chargeSource: CefrTestChargeSource;
  creditGrantId: string | null;
}

export interface CefrLatestResult {
  speakingLevel: string;
  vocabularyLevel: string;
  grammarLevel: string;
  finalLevel: string;
  summary: string | null;
  strengths: string[];
  focusAreas: string[];
  completedAt: Date;
}

@Injectable()
export class CefrAccessService {
  constructor(
    @InjectRepository(CefrSettings)
    private readonly settingsRepository: Repository<CefrSettings>,
    @InjectRepository(CefrUserState)
    private readonly stateRepository: Repository<CefrUserState>,
    @InjectRepository(CefrCreditGrant)
    private readonly grantRepository: Repository<CefrCreditGrant>,
    @InjectRepository(AiTutorLearnerProfile)
    private readonly legacyProfileRepository: Repository<AiTutorLearnerProfile>,
  ) {}

  async getSettings(manager?: EntityManager): Promise<CefrSettings> {
    const repository = manager
      ? manager.getRepository(CefrSettings)
      : this.settingsRepository;
    const where = { settingKey: DEFAULT_SETTING_KEY };
    const settings = await repository.findOne({ where });
    if (settings) return settings;

    await repository
      .createQueryBuilder()
      .insert()
      .values({ settingKey: DEFAULT_SETTING_KEY })
      .orIgnore()
      .execute();
    return repository.findOneOrFail({ where });
  }

  async getFreeTestLimit(manager?: EntityManager): Promise<number> {
    const settings = await this.getSettings(manager);
    return settings.freeTestsEnabled ? Math.max(0, settings.freeTestLimit) : 0;
  }

  /**
   * Tests that count toward the free limit, old and new. The older AI Tutor
   * counter is also read so that tests finished between the data copy and the
   * release of this code are never lost.
   */
  async getTestsTaken(
    userId: string,
    manager?: EntityManager,
  ): Promise<number> {
    const stateRepository = manager
      ? manager.getRepository(CefrUserState)
      : this.stateRepository;
    const legacyRepository = manager
      ? manager.getRepository(AiTutorLearnerProfile)
      : this.legacyProfileRepository;
    const state = await stateRepository.findOne({ where: { userId } });
    const legacy = await legacyRepository.findOne({ where: { userId } });
    return Math.max(state?.testsTaken ?? 0, legacy?.attemptCount ?? 0);
  }

  /** Same lock as the AI Tutor level test, because both share one count. */
  async lockUser(userId: string, manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `ai-tutor-level-test:${userId}`,
    ]);
  }

  private async setTestsTaken(
    userId: string,
    testsTaken: number,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .getRepository(CefrUserState)
      .upsert({ userId, testsTaken }, ['userId']);
  }

  async getCredits(userId: string): Promise<number> {
    const total = await this.grantRepository.sum('remainingCredits', {
      userId,
      refundHold: false,
    });
    return Number(total ?? 0);
  }

  /**
   * Uses a free test first, then one credit. Returns what was used, or null
   * when the user has neither. Call after lockUser in the same transaction.
   */
  async takeTest(
    userId: string,
    manager: EntityManager,
  ): Promise<CefrTestCharge | null> {
    const limit = await this.getFreeTestLimit(manager);
    const used = await this.getTestsTaken(userId, manager);
    if (used < limit) {
      await this.setTestsTaken(userId, used + 1, manager);
      return { chargeSource: CefrTestChargeSource.FREE, creditGrantId: null };
    }

    // Oldest purchase first; one waiting for a refund is used last.
    const repository = manager.getRepository(CefrCreditGrant);
    const grant = await repository.findOne({
      where: { userId, remainingCredits: MoreThan(0), refundHold: false },
      order: {
        refundRequestedAt: { direction: 'ASC', nulls: 'FIRST' },
        createdAt: 'ASC',
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (!grant) return null;

    grant.remainingCredits -= 1;
    // A used purchase can no longer be refunded by us.
    grant.refundRequestedAt = null;
    grant.refundRequestReason = null;
    await repository.save(grant);
    return {
      chargeSource: CefrTestChargeSource.CREDIT,
      creditGrantId: grant.id,
    };
  }

  /** Gives back exactly what takeTest used. Call after lockUser. */
  async returnTest(
    userId: string,
    charge: CefrTestCharge,
    manager: EntityManager,
  ): Promise<void> {
    if (charge.chargeSource === CefrTestChargeSource.CREDIT) {
      if (!charge.creditGrantId) return;
      // Nothing to give back when the store already refunded the purchase.
      await manager
        .getRepository(CefrCreditGrant)
        .update(
          { id: charge.creditGrantId, revokedAt: IsNull() },
          { remainingCredits: () => '"remainingCredits" + 1' },
        );
      return;
    }
    const used = await this.getTestsTaken(userId, manager);
    await this.setTestsTaken(userId, Math.max(0, used - 1), manager);
  }

  /** Stores the result of a test that was already counted at its start. */
  async saveLatestResult(
    userId: string,
    result: CefrLatestResult,
    manager: EntityManager,
  ): Promise<void> {
    const { completedAt, ...latest } = result;
    await manager
      .getRepository(CefrUserState)
      .update({ userId }, { ...latest, lastCompletedAt: completedAt });
  }

  /** Call inside the transaction that saves the test result. */
  async recordCompletedTest(
    userId: string,
    testsTaken: number,
    result: CefrLatestResult,
    manager: EntityManager,
  ): Promise<void> {
    const { completedAt, ...latest } = result;
    await manager
      .getRepository(CefrUserState)
      .upsert(
        { userId, testsTaken, ...latest, lastCompletedAt: completedAt },
        ['userId'],
      );
  }
}
