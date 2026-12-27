import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { StoreSubscription } from 'src/billing/google-play-subscriptions/entities/store-subscription.entity';
import { StoreSubscriptionStatus } from 'src/billing/types/google-play-subscription.type';
import { StoreOrderPackageSnapshot } from 'src/package-store/entities/store-order-package-snapshot.entity';
import {
  StorePackageType,
  StreakProtectionMode,
} from 'src/package-store/types/package-store.type';

import { UserStreak } from '../entities/user-streak.entity';

export interface UserStreakSummary {
  currentDays: number;
  longestDays: number;
  lastActivityDate: string | null;
  isUpdatedToday: boolean;
}

export interface StreakRestoreOffer {
  lostStreakDays: number;
  missedDays: number;
  requiredFreezes: number;
  availableFreezes: number;
  restoredStreakDays: number;
}

interface MonthlyProtectionPeriod {
  startsAt: Date;
  endsAt: Date;
}

@Injectable()
export class StreakService {
  constructor(
    @InjectRepository(UserStreak)
    private readonly userStreakRepository: Repository<UserStreak>,

    @InjectRepository(StoreSubscription)
    private readonly subscriptionRepository: Repository<StoreSubscription>,
  ) {}

  async getUserStreak(
    userId: string,
    currentDate?: string,
  ): Promise<UserStreak> {
    let streak = await this.userStreakRepository.findOne({
      where: { userId },
    });

    if (!streak) {
      streak = await this.userStreakRepository.save(
        this.userStreakRepository.create({
          userId,
          currentDays: 0,
          longestDays: 0,
          lastActivityDate: null,
          lastActivityAt: null,
          streakFreezeCount: 0,
        }),
      );
    }

    return this.resetExpiredStreakIfNeeded(
      streak,
      this.resolveActivityDate(currentDate),
    );
  }

  async getUserStreakSummary(
    userId: string,
    currentDate?: string,
  ): Promise<UserStreakSummary> {
    const resolvedDate = this.resolveActivityDate(currentDate);
    const streak = await this.getUserStreak(userId, resolvedDate);

    return {
      currentDays: streak.currentDays,
      longestDays: streak.longestDays,
      lastActivityDate: streak.lastActivityDate,
      isUpdatedToday: streak.lastActivityDate === resolvedDate,
    };
  }

  async updateDailyStreak(
    userId: string,
    activityDate?: string,
    activityAt = new Date(),
  ): Promise<UserStreakSummary> {
    const resolvedActivityDate = this.resolveActivityDate(activityDate);

    const streak = await this.getUserStreak(userId, resolvedActivityDate);

    if (streak.lastActivityDate === resolvedActivityDate) {
      streak.lastActivityAt = activityAt;

      const savedStreak = await this.userStreakRepository.save(streak);

      return this.toSummary(savedStreak, resolvedActivityDate);
    }

    if (!streak.lastActivityDate) {
      streak.currentDays = 1;
      streak.longestDays = Math.max(streak.longestDays, 1);
      streak.lastActivityDate = resolvedActivityDate;
      streak.lastActivityAt = activityAt;

      const savedStreak = await this.userStreakRepository.save(streak);

      return this.toSummary(savedStreak, resolvedActivityDate);
    }

    const lastDate = this.parseDate(streak.lastActivityDate);

    const currentDate = this.parseDate(resolvedActivityDate);

    const diffDays = this.diffDays(lastDate, currentDate);

    if (diffDays < 0) {
      return this.toSummary(streak, resolvedActivityDate);
    }

    if (diffDays === 1) {
      streak.currentDays += 1;
    } else {
      streak.currentDays = 1;
    }

    streak.longestDays = Math.max(streak.longestDays, streak.currentDays);

    streak.lastActivityDate = resolvedActivityDate;

    streak.lastActivityAt = activityAt;

    const savedStreak = await this.userStreakRepository.save(streak);

    return this.toSummary(savedStreak, resolvedActivityDate);
  }

  async addStreakFreeze(userId: string, count = 1) {
    const streak = await this.getUserStreak(userId);

    streak.streakFreezeCount += count;

    return this.userStreakRepository.save(streak);
  }

  async useStreakFreeze(userId: string) {
    const streak = await this.getUserStreak(userId);

    if (streak.streakFreezeCount <= 0) {
      return streak;
    }

    streak.streakFreezeCount -= 1;

    return this.userStreakRepository.save(streak);
  }

  /** What restoring the last lost streak costs, or null when none was lost. */
  async getRestoreOffer(
    streak: UserStreak,
    currentDate?: string,
    subscriptionRepository = this.subscriptionRepository,
  ): Promise<StreakRestoreOffer | null> {
    if (streak.lostStreakDays <= 0 || !streak.lostStreakLastDate) {
      return null;
    }

    const lostLastDate = this.parseDate(streak.lostStreakLastDate);

    // Days learned after the loss join the restored streak.
    const missedUntil = streak.lastActivityDate
      ? this.addDays(
          this.parseDate(streak.lastActivityDate),
          1 - streak.currentDays,
        )
      : this.parseDate(this.resolveActivityDate(currentDate));

    const missedDays = this.diffDays(lostLastDate, missedUntil) - 1;

    if (missedDays < 0) {
      return null;
    }

    return {
      lostStreakDays: streak.lostStreakDays,
      missedDays,
      requiredFreezes: await this.countUnprotectedDays(
        streak.userId,
        this.addDays(lostLastDate, 1),
        missedDays,
        subscriptionRepository,
      ),
      availableFreezes: streak.streakFreezeCount,
      // Covered days count, as they do when a freeze is used automatically.
      restoredStreakDays:
        streak.lostStreakDays + missedDays + streak.currentDays,
    };
  }

  /** `expectedFreezes` is the cost the learner agreed to. */
  async restoreLostStreak(
    userId: string,
    expectedFreezes: number,
    currentDate?: string,
  ): Promise<UserStreak> {
    await this.getUserStreak(userId, currentDate);

    return this.userStreakRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(UserStreak);

      const streak = await repository.findOne({
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });

      const offer =
        streak &&
        (await this.getRestoreOffer(
          streak,
          currentDate,
          manager.getRepository(StoreSubscription),
        ));

      if (!streak || !offer) {
        throw new BadRequestException('There is no lost streak to restore.');
      }

      if (offer.requiredFreezes !== expectedFreezes) {
        throw new ConflictException(
          'The number of missed days has changed. Please check it again.',
        );
      }

      if (offer.requiredFreezes > streak.streakFreezeCount) {
        throw new BadRequestException(
          'You do not have enough Streak Freezes to restore this streak.',
        );
      }

      if (!streak.lastActivityDate) {
        const lastCoveredDate = this.addDays(
          this.parseDate(streak.lostStreakLastDate!),
          offer.missedDays,
        );

        streak.lastActivityDate = this.formatDate(lastCoveredDate);
        streak.lastActivityAt = lastCoveredDate;
      }

      streak.streakFreezeCount -= offer.requiredFreezes;
      streak.currentDays = offer.restoredStreakDays;
      streak.longestDays = Math.max(streak.longestDays, streak.currentDays);
      streak.lostStreakDays = 0;
      streak.lostStreakLastDate = null;

      return repository.save(streak);
    });
  }

  private isExpired(streak: UserStreak, currentDate: string): boolean {
    return (
      Boolean(streak.lastActivityDate) &&
      streak.currentDays > 0 &&
      this.diffDays(
        this.parseDate(streak.lastActivityDate!),
        this.parseDate(currentDate),
      ) > 1
    );
  }

  private async resetExpiredStreakIfNeeded(
    streak: UserStreak,
    currentDate: string,
  ): Promise<UserStreak> {
    if (!this.isExpired(streak, currentDate)) {
      return streak;
    }

    // The app asks for the streak from several screens at once. The lock keeps
    // a slower request from undoing a restore or a purchase.
    return this.userStreakRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(UserStreak);

      const locked = await repository.findOne({
        where: { userId: streak.userId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!locked || !this.isExpired(locked, currentDate)) {
        return locked ?? streak;
      }

      const lastDate = this.parseDate(locked.lastActivityDate!);

      const missedDays =
        this.diffDays(lastDate, this.parseDate(currentDate)) - 1;

      const requiredFreezes = await this.countUnprotectedDays(
        locked.userId,
        this.addDays(lastDate, 1),
        missedDays,
        manager.getRepository(StoreSubscription),
      );

      if (requiredFreezes > locked.streakFreezeCount) {
        // Freezes that cannot save the streak are kept for restoring it.
        locked.lostStreakDays = locked.currentDays;
        locked.lostStreakLastDate = locked.lastActivityDate;
        locked.currentDays = 0;
        locked.lastActivityDate = null;
        locked.lastActivityAt = null;

        return repository.save(locked);
      }

      const lastMissedDate = this.addDays(lastDate, missedDays);

      locked.streakFreezeCount -= requiredFreezes;
      locked.currentDays += missedDays;
      locked.longestDays = Math.max(locked.longestDays, locked.currentDays);
      locked.lastActivityDate = this.formatDate(lastMissedDate);
      locked.lastActivityAt = lastMissedDate;

      return repository.save(locked);
    });
  }

  /** Days that need a freeze because no monthly plan covered them. */
  private async countUnprotectedDays(
    userId: string,
    firstDate: Date,
    days: number,
    subscriptionRepository: Repository<StoreSubscription>,
  ): Promise<number> {
    if (days <= 0) {
      return 0;
    }

    const periods = await this.findMonthlyProtectionPeriods(
      userId,
      firstDate,
      this.addDays(firstDate, days - 1),
      subscriptionRepository,
    );

    let unprotectedDays = 0;

    for (let index = 0; index < days; index += 1) {
      if (
        !this.isDateProtectedByMonthlyPlan(
          this.addDays(firstDate, index),
          periods,
        )
      ) {
        unprotectedDays += 1;
      }
    }

    return unprotectedDays;
  }

  private async findMonthlyProtectionPeriods(
    userId: string,
    rangeStart: Date,
    rangeEnd: Date,
    subscriptionRepository: Repository<StoreSubscription>,
  ): Promise<MonthlyProtectionPeriod[]> {
    const rangeEndExclusive = this.addDays(rangeEnd, 1);

    const subscriptions = await subscriptionRepository
      .createQueryBuilder('subscription')
      .innerJoin(
        StoreOrderPackageSnapshot,
        'snapshot',
        'snapshot.orderId = subscription.initialOrderId',
      )
      .where('subscription.userId = :userId', {
        userId,
      })
      .andWhere('snapshot.packageType = :packageType', {
        packageType: StorePackageType.STREAK_FREEZE,
      })
      .andWhere('snapshot.streakProtectionMode = :protectionMode', {
        protectionMode: StreakProtectionMode.MONTHLY_UNLIMITED,
      })
      .andWhere('subscription.expiresAt IS NOT NULL')
      .andWhere(
        `COALESCE(
      "subscription"."startedAt",
      "subscription"."createdAt"
    ) < :rangeEndExclusive`,
        {
          rangeEndExclusive,
        },
      )
      .andWhere('subscription.expiresAt > :rangeStart', {
        rangeStart,
      })
      .andWhere('subscription.status NOT IN (:...excludedStatuses)', {
        excludedStatuses: [
          StoreSubscriptionStatus.PENDING,
          StoreSubscriptionStatus.PENDING_PURCHASE_CANCELED,
          StoreSubscriptionStatus.UNKNOWN,
        ],
      })
      .getMany();

    const periods: MonthlyProtectionPeriod[] = [];

    for (const subscription of subscriptions) {
      const startsAt = subscription.startedAt ?? subscription.createdAt;

      let endsAt = subscription.expiresAt;

      if (!endsAt) {
        continue;
      }

      /*
       * Revocation removes protection from the
       * revocation time onward.
       */
      if (subscription.revokedAt && subscription.revokedAt < endsAt) {
        endsAt = subscription.revokedAt;
      }

      /*
       * ON_HOLD and PAUSED suspend entitlement.
       * lastEventTime represents when that latest
       * suspension state was received.
       */
      if (
        (subscription.status === StoreSubscriptionStatus.ON_HOLD ||
          subscription.status === StoreSubscriptionStatus.PAUSED) &&
        subscription.lastEventTime &&
        subscription.lastEventTime < endsAt
      ) {
        endsAt = subscription.lastEventTime;
      }

      if (endsAt <= startsAt) {
        continue;
      }

      periods.push({
        startsAt,
        endsAt,
      });
    }

    return periods;
  }

  private isDateProtectedByMonthlyPlan(
    missedDate: Date,
    periods: MonthlyProtectionPeriod[],
  ): boolean {
    const dayStart = missedDate;

    const dayEndExclusive = this.addDays(missedDate, 1);

    return periods.some(
      (period) => period.startsAt < dayEndExclusive && period.endsAt > dayStart,
    );
  }

  private addDays(date: Date, days: number): Date {
    const nextDate = new Date(date);

    nextDate.setUTCDate(nextDate.getUTCDate() + days);

    return nextDate;
  }

  private formatDate(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private toSummary(
    streak: UserStreak,
    currentDate: string,
  ): UserStreakSummary {
    return {
      currentDays: streak.currentDays,
      longestDays: streak.longestDays,
      lastActivityDate: streak.lastActivityDate,
      isUpdatedToday: streak.lastActivityDate === currentDate,
    };
  }

  private resolveActivityDate(activityDate?: string): string {
    const dateOnly = activityDate?.slice(0, 10);

    if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
      return dateOnly;
    }

    return new Date().toISOString().slice(0, 10);
  }

  private parseDate(date: string): Date {
    return new Date(`${date}T00:00:00.000Z`);
  }

  private diffDays(first: Date, second: Date): number {
    const oneDayMs = 24 * 60 * 60 * 1000;

    return Math.round((second.getTime() - first.getTime()) / oneDayMs);
  }
}
