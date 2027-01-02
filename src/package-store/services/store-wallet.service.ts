import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import {
  EXAM_CREDIT_TYPES,
  EXAM_CREDITS,
  isExamCreditType,
} from 'src/exam-credits/constants/exam-credits.constant';
import {
  type ExamCreditGrant,
  getUsedCredits,
} from 'src/exam-credits/entities/exam-credit-grant.base';
import type { ExamCreditPackageType } from 'src/exam-credits/types/exam-credits.type';
import { UserStreak } from 'src/module-2/scoring/entities/user-streak.entity';
import { CvEconomyConfig } from '../entities/cv-economy-config.entity';
import { StoreOrder } from '../entities/store-order.entity';
import { UserStoreWallet } from '../entities/user-store-wallet.entity';
import {
  CvGenerationChargeSource,
  StorePackageType,
  StreakProtectionMode,
} from '../types/package-store.type';
import { PaymentRequiredException } from 'src/common/exceptions/payment-required.exception';
import { StoreOrderReversal } from '../entities/store-order-reversal.entity';
import { GooglePlaySubscriptionLifecycleService } from 'src/billing/google-play-subscriptions/services/google-play-subscription-lifecycle.service';

@Injectable()
export class StoreWalletService {
  constructor(
    @InjectRepository(CvEconomyConfig)
    private readonly configRepository: Repository<CvEconomyConfig>,

    private readonly dataSource: DataSource,

    private readonly googlePlaySubscriptionLifecycleService: GooglePlaySubscriptionLifecycleService,
  ) {}

  async initializeForNewUser(userId: string) {
    return this.dataSource.transaction(async (manager) => {
      const wallet = await this.getOrCreateWallet(userId, manager, true);

      return this.mapBalances(userId, wallet, manager);
    });
  }

  async getBalances(userId: string) {
    return this.dataSource.transaction(async (manager) => {
      const wallet = await this.getOrCreateWallet(userId, manager, true);

      return this.mapBalances(userId, wallet, manager);
    });
  }

  async getBalancesWithManager(userId: string, manager: EntityManager) {
    const wallet = await this.getOrCreateWallet(userId, manager, true);

    return this.mapBalances(userId, wallet, manager);
  }

  async grantLeaderboardReward(params: {
    userId: string;
    aiVoiceMinutes?: number;
    aiTextTokens?: number;
    cvCredits?: number;
    streakFreezes?: number;
  }) {
    const amounts = [
      params.aiVoiceMinutes ?? 0,
      params.aiTextTokens ?? 0,
      params.cvCredits ?? 0,
      params.streakFreezes ?? 0,
    ];

    if (amounts.some((amount) => !Number.isInteger(amount) || amount < 0)) {
      throw new BadRequestException(
        'Leaderboard reward balances must use non-negative integers.',
      );
    }

    if (amounts.every((amount) => amount === 0)) {
      throw new BadRequestException(
        'The leaderboard reward amount is invalid.',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const wallet = await this.getOrCreateWallet(params.userId, manager, true);
      const streak = await this.getOrCreateStreak(params.userId, manager);

      const grantedVoiceMinutes = params.aiVoiceMinutes ?? 0;
      wallet.aiVoiceSeconds += grantedVoiceMinutes * 60;
      wallet.aiVoiceMinutes = Math.ceil(wallet.aiVoiceSeconds / 60);
      wallet.aiTextTokens += params.aiTextTokens ?? 0;
      wallet.cvCredits += params.cvCredits ?? 0;
      streak.streakFreezeCount += params.streakFreezes ?? 0;

      await manager.getRepository(UserStoreWallet).save(wallet);
      await manager.getRepository(UserStreak).save(streak);

      return this.mapBalances(params.userId, wallet, manager);
    });
  }

  /**
   * Call this only when the user performs a final
   * CV generation/download.
   *
   * Editing an existing CV should not call this method.
   */
  async consumeCvCredit(
    userId: string,
    manager?: EntityManager,
  ): Promise<{
    remainingCredits: number;
  }> {
    const result = await this.consumeCvGenerationAccess(userId, manager);

    return {
      remainingCredits: result.paidCreditsRemaining,
    };
  }

  /**
   * Purchased CV credits only. Resume Studio manages its free-creation quota
   * separately from the legacy CV generation flow, so it must never consume
   * the wallet's legacy free allowance here.
   */
  async getPurchasedCvCredits(
    userId: string,
    manager?: EntityManager,
  ): Promise<number> {
    if (!manager) {
      return this.dataSource.transaction((transactionManager) =>
        this.getPurchasedCvCredits(userId, transactionManager),
      );
    }

    const wallet = await this.getOrCreateWallet(userId, manager, true);
    return wallet.cvCredits;
  }

  async consumePurchasedCvCredit(
    userId: string,
    manager?: EntityManager,
  ): Promise<{ remainingCredits: number }> {
    if (!manager) {
      return this.dataSource.transaction((transactionManager) =>
        this.consumePurchasedCvCredit(userId, transactionManager),
      );
    }

    const wallet = await this.getLockedWallet(userId, manager);

    if (wallet.cvCredits <= 0) {
      throw new PaymentRequiredException(
        'No CV creation credits are available. Purchase a CV credit to create another CV.',
      );
    }

    wallet.cvCredits -= 1;
    await manager.getRepository(UserStoreWallet).save(wallet);

    return {
      remainingCredits: wallet.cvCredits,
    };
  }

  async refundPurchasedCvCredit(
    userId: string,
    manager?: EntityManager,
  ): Promise<void> {
    if (!manager) {
      await this.dataSource.transaction((transactionManager) =>
        this.refundPurchasedCvCredit(userId, transactionManager),
      );
      return;
    }

    const wallet = await this.getLockedWallet(userId, manager);
    wallet.cvCredits += 1;
    await manager.getRepository(UserStoreWallet).save(wallet);
  }

  async consumeCvGenerationAccess(
    userId: string,
    manager?: EntityManager,
  ): Promise<{
    source: CvGenerationChargeSource;
    freeGenerationsRemaining: number;
    paidCreditsRemaining: number;
  }> {
    if (!manager) {
      return this.dataSource.transaction((transactionManager) =>
        this.consumeCvGenerationAccess(userId, transactionManager),
      );
    }

    const wallet = await this.getLockedWallet(userId, manager);

    let source: CvGenerationChargeSource;

    if (wallet.freeCvGenerationsRemaining > 0) {
      wallet.freeCvGenerationsRemaining -= 1;

      source = CvGenerationChargeSource.FREE_ALLOWANCE;
    } else if (wallet.cvCredits > 0) {
      wallet.cvCredits -= 1;

      source = CvGenerationChargeSource.PAID_CREDIT;
    } else {
      throw new PaymentRequiredException(
        'Your three free CV creations have ended. Purchase a CV credit to create another CV.',
      );
    }

    await manager.getRepository(UserStoreWallet).save(wallet);

    return {
      source,
      freeGenerationsRemaining: wallet.freeCvGenerationsRemaining,
      paidCreditsRemaining: wallet.cvCredits,
    };
  }

  async refundCvGenerationAccess(
    userId: string,
    source: CvGenerationChargeSource,
    manager?: EntityManager,
  ): Promise<void> {
    if (source === CvGenerationChargeSource.NONE) {
      return;
    }

    if (!manager) {
      await this.dataSource.transaction((transactionManager) =>
        this.refundCvGenerationAccess(userId, source, transactionManager),
      );

      return;
    }

    const wallet = await this.getLockedWallet(userId, manager);

    if (source === CvGenerationChargeSource.FREE_ALLOWANCE) {
      wallet.freeCvGenerationsRemaining += 1;
    }

    if (source === CvGenerationChargeSource.PAID_CREDIT) {
      wallet.cvCredits += 1;
    }

    await manager.getRepository(UserStoreWallet).save(wallet);
  }

  async isCvEditingWithoutCreditAllowed(
    manager?: EntityManager,
  ): Promise<boolean> {
    const config = await this.getOrCreateCvEconomyConfig(manager);

    return config.allowEditingWithoutCredit;
  }

  /**
   * Internal backend method for the AI speaking/chat service.
   * Do not expose this as a public controller endpoint.
   */
  async consumeAiResources(params: {
    userId: string;
    voiceMinutes: number;
    textTokens: number;
  }) {
    if (
      !Number.isInteger(params.voiceMinutes) ||
      params.voiceMinutes < 0 ||
      !Number.isInteger(params.textTokens) ||
      params.textTokens < 0
    ) {
      throw new BadRequestException(
        'AI resource usage must use non-negative integers.',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      if (params.voiceMinutes > 0) {
        await this.consumeAiVoiceSeconds(
          params.userId,
          params.voiceMinutes * 60,
          manager,
        );
      }
      if (params.textTokens > 0) {
        await this.consumeAiTextTokens(
          params.userId,
          params.textTokens,
          manager,
        );
      }

      const wallet = await this.getLockedWallet(params.userId, manager);
      return {
        voiceMinutesRemaining: Math.ceil(wallet.aiVoiceSeconds / 60),
        voiceSecondsRemaining: wallet.aiVoiceSeconds,
        textTokensRemaining: wallet.aiTextTokens,
      };
    });
  }

  async consumeAiTextTokens(
    userId: string,
    textTokens: number,
    manager?: EntityManager,
  ) {
    if (!Number.isInteger(textTokens) || textTokens < 0) {
      throw new BadRequestException(
        'AI text token usage must use a non-negative integer.',
      );
    }

    if (!manager) {
      return this.dataSource.transaction((transactionManager) =>
        this.consumeAiTextTokens(userId, textTokens, transactionManager),
      );
    }

    const wallet = await this.getLockedWallet(userId, manager);
    if (wallet.aiTextTokens < textTokens) {
      throw new PaymentRequiredException(
        'Your AI text token balance is insufficient.',
      );
    }

    wallet.aiTextTokens -= textTokens;
    await manager.getRepository(UserStoreWallet).save(wallet);

    return this.mapBalances(userId, wallet, manager);
  }

  async consumeAiVoiceSeconds(
    userId: string,
    voiceSeconds: number,
    manager?: EntityManager,
  ) {
    if (!Number.isInteger(voiceSeconds) || voiceSeconds < 0) {
      throw new BadRequestException(
        'AI voice usage must use a non-negative number of seconds.',
      );
    }

    if (!manager) {
      return this.dataSource.transaction((transactionManager) =>
        this.consumeAiVoiceSeconds(userId, voiceSeconds, transactionManager),
      );
    }

    const wallet = await this.getLockedWallet(userId, manager);
    if (wallet.aiVoiceSeconds < voiceSeconds) {
      throw new PaymentRequiredException(
        'Your AI voice balance is insufficient.',
      );
    }

    wallet.aiVoiceSeconds -= voiceSeconds;
    wallet.aiVoiceMinutes = Math.ceil(wallet.aiVoiceSeconds / 60);
    await manager.getRepository(UserStoreWallet).save(wallet);

    return this.mapBalances(userId, wallet, manager);
  }

  async grantOrder(order: StoreOrder, manager: EntityManager) {
    const wallet = await this.getOrCreateWallet(order.userId, manager, true);

    const streak = await this.getOrCreateStreak(order.userId, manager, true);

    const snapshot = order.snapshot;
    const reversal = order.reversal;

    if (!snapshot || !reversal) {
      throw new BadRequestException(
        'Order snapshot or reversal record is missing.',
      );
    }

    if (snapshot.packageType === StorePackageType.AI_BUNDLE) {
      wallet.aiVoiceSeconds += (snapshot.voiceMinutes ?? 0) * 60;

      wallet.aiVoiceMinutes = Math.ceil(wallet.aiVoiceSeconds / 60);

      wallet.aiTextTokens += snapshot.textTokens ?? 0;
    }

    if (snapshot.packageType === StorePackageType.CV_CREDIT) {
      wallet.cvCredits += snapshot.cvCreditCount ?? 0;
    }

    if (isExamCreditType(snapshot.packageType)) {
      await this.grantExamCredits(order, snapshot.packageType, manager);
    }

    if (snapshot.packageType === StorePackageType.STREAK_FREEZE) {
      if (
        snapshot.streakProtectionMode === StreakProtectionMode.MONTHLY_UNLIMITED
      ) {
        const now = new Date();

        const currentExpiry =
          wallet.unlimitedStreakProtectionUntil &&
          wallet.unlimitedStreakProtectionUntil > now
            ? wallet.unlimitedStreakProtectionUntil
            : now;

        reversal.unlimitedProtectionPreviousUntil =
          wallet.unlimitedStreakProtectionUntil;

        const verifiedSubscriptionExpiry =
          this.getVerifiedSubscriptionExpiry(order);

        let grantedUntil: Date;

        if (order.providerSnapshot?.applePackageCoupon &&
            order.providerTransaction?.verificationPayload?.source === 'app_store_server_api') {
          // Do not invent another month while Apple lifecycle sync is pending.
          const expiry = new Date(String(order.providerTransaction.verificationPayload.expiresDate));
          grantedUntil = expiry > currentExpiry ? expiry : new Date(currentExpiry);
        } else if (verifiedSubscriptionExpiry && verifiedSubscriptionExpiry > now) {
          grantedUntil =
            verifiedSubscriptionExpiry > currentExpiry
              ? verifiedSubscriptionExpiry
              : new Date(currentExpiry);
        } else {
          grantedUntil = new Date(currentExpiry);

          grantedUntil.setUTCDate(
            grantedUntil.getUTCDate() + (snapshot.protectionDurationDays ?? 30),
          );
        }

        wallet.unlimitedStreakProtectionUntil = grantedUntil;

        reversal.unlimitedProtectionGrantedUntil = grantedUntil;
      } else {
        streak.streakFreezeCount += snapshot.freezeCount ?? 0;
      }
    }

    await manager.getRepository(UserStoreWallet).save(wallet);

    await manager.getRepository(UserStreak).save(streak);

    await manager.getRepository(StoreOrderReversal).save(reversal);

    return this.mapBalances(order.userId, wallet, manager);
  }

  private getVerifiedSubscriptionExpiry(order: StoreOrder): Date | null {
    const payload = order.providerTransaction?.verificationPayload;

    if (!payload) {
      return null;
    }

    if (payload.source !== 'google_play_developer_api_subscription') {
      return null;
    }

    const rawExpiry = payload.expiryTime;

    if (typeof rawExpiry !== 'string') {
      return null;
    }

    const expiry = new Date(rawExpiry);

    if (Number.isNaN(expiry.getTime())) {
      return null;
    }

    return expiry;
  }
  /**
   * On refund only unused balance can be removed.
   *
   * For example, if the user bought 10 CV credits,
   * used 4, and then receives a refund, only the
   * remaining 6 credits can be reversed.
   */
  async reverseOrder(order: StoreOrder, manager: EntityManager) {
    const wallet = await this.getOrCreateWallet(order.userId, manager, true);

    const streak = await this.getOrCreateStreak(order.userId, manager, true);

    const snapshot = order.snapshot;
    const reversal = order.reversal;

    if (!snapshot || !reversal) {
      throw new BadRequestException(
        'Order snapshot or reversal record is missing.',
      );
    }

    reversal.reversedVoiceMinutes = Math.min(
      Math.floor(wallet.aiVoiceSeconds / 60),
      snapshot.voiceMinutes ?? 0,
    );

    reversal.reversedTextTokens = Math.min(
      wallet.aiTextTokens,
      snapshot.textTokens ?? 0,
    );

    reversal.reversedCvCredits = Math.min(
      wallet.cvCredits,
      snapshot.cvCreditCount ?? 0,
    );

    wallet.aiVoiceSeconds -= reversal.reversedVoiceMinutes * 60;
    wallet.aiVoiceMinutes = Math.ceil(wallet.aiVoiceSeconds / 60);

    wallet.aiTextTokens -= reversal.reversedTextTokens;

    wallet.cvCredits -= reversal.reversedCvCredits;

    if (isExamCreditType(snapshot.packageType)) {
      await this.revokeExamCredits(order.id, snapshot.packageType, manager);
    }

    if (
      snapshot.packageType === StorePackageType.STREAK_FREEZE &&
      snapshot.streakProtectionMode === StreakProtectionMode.MONTHLY_UNLIMITED
    ) {
      const currentExpiry =
        wallet.unlimitedStreakProtectionUntil?.getTime() ?? null;

      const grantedExpiry =
        reversal.unlimitedProtectionGrantedUntil?.getTime() ?? null;

      if (
        currentExpiry !== null &&
        grantedExpiry !== null &&
        currentExpiry === grantedExpiry
      ) {
        wallet.unlimitedStreakProtectionUntil =
          reversal.unlimitedProtectionPreviousUntil;
      }

      reversal.reversedFreezeCount = 0;
    } else {
      const freezeCount = snapshot.freezeCount ?? 0;

      // Partial refunds already took back the freezes of their units.
      const refundedFreezes =
        (freezeCount / snapshot.quantity) * reversal.refundedQuantity;

      const reversedNow = Math.min(
        streak.streakFreezeCount,
        freezeCount - refundedFreezes,
      );

      streak.streakFreezeCount -= reversedNow;

      reversal.reversedFreezeCount =
        reversedNow +
        (reversal.refundedQuantity > 0 ? reversal.reversedFreezeCount : 0);
    }

    await manager.getRepository(UserStoreWallet).save(wallet);

    await manager.getRepository(UserStreak).save(streak);

    await manager.getRepository(StoreOrderReversal).save(reversal);

    return this.mapBalances(order.userId, wallet, manager);
  }

  private lockExamGrant(
    orderId: string,
    packageType: ExamCreditPackageType,
    manager: EntityManager,
  ): Promise<ExamCreditGrant | null> {
    return manager.getRepository(EXAM_CREDITS[packageType].grant).findOne({
      where: { orderId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async grantExamCredits(
    order: StoreOrder,
    packageType: ExamCreditPackageType,
    manager: EntityManager,
  ): Promise<void> {
    const { grant, countColumn, label } = EXAM_CREDITS[packageType];
    const repository = manager.getRepository(grant);
    const existing = await this.lockExamGrant(order.id, packageType, manager);

    if (existing) {
      // The store reversed an earlier refund.
      existing.remainingCredits += existing.revokedCredits;
      existing.revokedCredits = 0;
      existing.revokedAt = null;
      await repository.save(existing);
      return;
    }

    const credits = order.snapshot[countColumn] ?? 0;

    if (credits < 1) {
      throw new BadRequestException(
        `The ${label} package has no test credits.`,
      );
    }

    await repository.save(
      repository.create({
        orderId: order.id,
        userId: order.userId,
        totalCredits: credits,
        remainingCredits: credits,
      }),
    );
  }

  /** Takes back only the unused credits of this order. */
  private async revokeExamCredits(
    orderId: string,
    packageType: ExamCreditPackageType,
    manager: EntityManager,
  ): Promise<void> {
    const grant = await this.lockExamGrant(orderId, packageType, manager);

    if (!grant) return;

    grant.revokedCredits += grant.remainingCredits;
    grant.remainingCredits = 0;
    grant.revokedAt = new Date();
    grant.refundHold = false;
    grant.refundRequestedAt = null;
    await manager.getRepository(EXAM_CREDITS[packageType].grant).save(grant);
  }

  /** Takes back the unused credits of refunded units of an active order. */
  async reverseExamCreditUnits(
    order: StoreOrder,
    packageType: ExamCreditPackageType,
    units: number,
    manager: EntityManager,
  ): Promise<number> {
    const { snapshot, reversal } = order;
    const { grant: entity, countColumn } = EXAM_CREDITS[packageType];
    const grant = await this.lockExamGrant(order.id, packageType, manager);
    const reversedNow = Math.min(
      grant?.remainingCredits ?? 0,
      ((snapshot[countColumn] ?? 0) / snapshot.quantity) * units,
    );

    if (grant) {
      grant.remainingCredits -= reversedNow;
      grant.revokedCredits += reversedNow;
      await manager.getRepository(entity).save(grant);
    }

    reversal.refundedQuantity += units;
    await manager.getRepository(StoreOrderReversal).save(reversal);

    return reversedNow;
  }

  /**
   * One used test ends our own refund. The credits stay blocked while the
   * store processes the refund, so none can be spent in between.
   */
  async holdExamCreditsForRefund(
    orderId: string,
    packageType: ExamCreditPackageType,
    manager: EntityManager,
  ): Promise<void> {
    const { grant: entity, label } = EXAM_CREDITS[packageType];
    const grant = await this.lockExamGrant(orderId, packageType, manager);

    if (!grant) {
      throw new ConflictException(`This order has no ${label} test credits.`);
    }

    if (getUsedCredits(grant) > 0) {
      throw new ConflictException(
        'This purchase cannot be refunded because a test credit was already used.',
      );
    }

    grant.refundHold = true;
    await manager.getRepository(entity).save(grant);
  }

  /** Does nothing for orders without exam credits. */
  async releaseExamRefundHold(orderId: string): Promise<void> {
    for (const packageType of EXAM_CREDIT_TYPES) {
      await this.dataSource
        .getRepository(EXAM_CREDITS[packageType].grant)
        .update({ orderId, refundHold: true }, { refundHold: false });
    }
  }

  /** Takes back the unused freezes of refunded units of an active order. */
  async reverseFreezeUnits(
    order: StoreOrder,
    units: number,
    manager: EntityManager,
  ): Promise<number> {
    const streak = await this.getOrCreateStreak(order.userId, manager, true);

    const { snapshot, reversal } = order;

    const reversedNow = Math.min(
      streak.streakFreezeCount,
      ((snapshot.freezeCount ?? 0) / snapshot.quantity) * units,
    );

    streak.streakFreezeCount -= reversedNow;
    reversal.reversedFreezeCount += reversedNow;
    reversal.refundedQuantity += units;

    await manager.getRepository(UserStreak).save(streak);
    await manager.getRepository(StoreOrderReversal).save(reversal);

    return reversedNow;
  }

  async getOrCreateCvEconomyConfig(manager?: EntityManager) {
    const repository = manager
      ? manager.getRepository(CvEconomyConfig)
      : this.configRepository;

    let config = await repository.findOne({
      where: {
        configKey: 'default',
      },
    });

    if (!config) {
      config = await repository.save(
        repository.create({
          configKey: 'default',
          freeCreditsPerSignup: 3,
          allowEditingWithoutCredit: true,
          updatedByAdminId: null,
        }),
      );
    }

    return config;
  }

  private async consumeCvCreditWithManager(
    userId: string,
    manager: EntityManager,
  ) {
    const wallet = await this.getOrCreateWallet(userId, manager, true);

    // if (wallet.cvCredits <= 0) {
    //   throw new PaymentRequiredException(
    //     'No CV credits are available. Purchase a CV credit package first.',
    //   );
    // }

    wallet.cvCredits -= 1;

    await manager.getRepository(UserStoreWallet).save(wallet);

    return {
      remainingCredits: wallet.cvCredits,
    };
  }

  private async getLockedWallet(userId: string, manager: EntityManager) {
    await this.getOrCreateWallet(userId, manager, true);

    const wallet = await manager.getRepository(UserStoreWallet).findOne({
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!wallet) {
      throw new BadRequestException(
        'The user store wallet could not be initialized.',
      );
    }

    if (wallet.aiVoiceSeconds === 0 && wallet.aiVoiceMinutes > 0) {
      wallet.aiVoiceSeconds = wallet.aiVoiceMinutes * 60;
      await manager.getRepository(UserStoreWallet).save(wallet);
    }

    return wallet;
  }

  private async getOrCreateWallet(
    userId: string,
    manager: EntityManager,
    grantSignupCredits: boolean,
  ) {
    const repository = manager.getRepository(UserStoreWallet);

    let wallet = await repository.findOne({
      where: {
        userId,
      },
    });

    if (!wallet) {
      wallet = await repository.save(
        repository.create({
          userId,
          aiVoiceMinutes: 0,
          aiVoiceSeconds: 0,
          aiTextTokens: 0,

          /*
           * Purchased CV credits only.
           */
          cvCredits: 0,

          /*
           * The free allowance is stored separately.
           */
          freeCvGenerationsRemaining: 0,
          freeCvGenerationsGrantedAt: null,

          signupCvCreditsGrantedAt: null,

          unlimitedStreakProtectionUntil: null,
        }),
      );
    }

    if (grantSignupCredits && !wallet.freeCvGenerationsGrantedAt) {
      const config = await this.getOrCreateCvEconomyConfig(manager);

      wallet.freeCvGenerationsRemaining = config.freeCreditsPerSignup;

      wallet.freeCvGenerationsGrantedAt = new Date();

      /*
       * Keep the legacy timestamp populated for
       * backward compatibility.
       */
      wallet.signupCvCreditsGrantedAt ??= wallet.freeCvGenerationsGrantedAt;

      wallet = await repository.save(wallet);
    }

    return wallet;
  }

  private async getOrCreateStreak(
    userId: string,
    manager: EntityManager,
    lock = false,
  ) {
    const repository = manager.getRepository(UserStreak);

    let streak = await repository.findOne({
      where: {
        userId,
      },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });

    if (!streak) {
      streak = await repository.save(
        repository.create({
          userId,
          currentDays: 0,
          longestDays: 0,
          lastActivityDate: null,
          lastActivityAt: null,
          streakFreezeCount: 0,
        }),
      );
    }

    return streak;
  }

  private async mapBalances(
    userId: string,
    wallet: UserStoreWallet,
    manager: EntityManager,
  ) {
    const streak = await this.getOrCreateStreak(userId, manager);

    const config = await this.getOrCreateCvEconomyConfig(manager);

    const activeSubscription =
      await this.googlePlaySubscriptionLifecycleService.findCurrentStreakProtectionForUser(
        userId,
        manager,
      );

    const now = new Date();

    const unlimitedProtectionActive = Boolean(
      wallet.unlimitedStreakProtectionUntil &&
      wallet.unlimitedStreakProtectionUntil > now,
    );

    return {
      ai: {
        voiceMinutes: wallet.aiVoiceSeconds / 60,

        voiceSeconds: wallet.aiVoiceSeconds,

        textTokens: wallet.aiTextTokens,
      },

      streakFreeze: {
        count: streak.streakFreezeCount,

        unlimitedProtection: {
          active: unlimitedProtectionActive,

          expiresAt: unlimitedProtectionActive
            ? wallet.unlimitedStreakProtectionUntil
            : null,

          subscription: activeSubscription
            ? {
                id: activeSubscription.id,

                provider: activeSubscription.provider,

                packageId: activeSubscription.packageId,

                productId: activeSubscription.productId,

                basePlanId: activeSubscription.basePlanId,

                offerId: activeSubscription.offerId,

                status: activeSubscription.status,

                entitlementStatus: activeSubscription.entitlementStatus,

                autoRenewEnabled: activeSubscription.autoRenewEnabled,

                startedAt: activeSubscription.startedAt,

                expiresAt: activeSubscription.expiresAt,

                canceledAt: activeSubscription.canceledAt,
              }
            : null,
        },
      },

      cv: {
        /*
         * Purchased credits only.
         */
        credits: wallet.cvCredits,

        freeCreditsPerSignup: config.freeCreditsPerSignup,

        freeGenerationsLimit: config.freeCreditsPerSignup,

        freeGenerationsRemaining: wallet.freeCvGenerationsRemaining,

        freeLimitExhausted: wallet.freeCvGenerationsRemaining <= 0,

        totalGenerationsAvailable:
          wallet.freeCvGenerationsRemaining + wallet.cvCredits,

        canCreate:
          wallet.freeCvGenerationsRemaining > 0 || wallet.cvCredits > 0,

        nextGenerationUses:
          wallet.freeCvGenerationsRemaining > 0
            ? 'free'
            : wallet.cvCredits > 0
              ? 'credit'
              : 'none',

        allowEditingWithoutCredit: config.allowEditingWithoutCredit,
      },
    };
  }
}
