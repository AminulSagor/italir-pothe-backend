import { Repository } from 'typeorm';

import { StoreSubscription } from 'src/billing/google-play-subscriptions/entities/store-subscription.entity';

import { UserStreak } from '../entities/user-streak.entity';
import { StreakService } from './streak.service';

describe('StreakService', () => {
  const userId = '00000000-0000-4000-8000-000000000001';

  function createService(streak: UserStreak) {
    const noMonthlyPlan = {
      innerJoin: () => noMonthlyPlan,
      where: () => noMonthlyPlan,
      andWhere: () => noMonthlyPlan,
      getMany: async () => [],
    };

    const subscriptionRepository = {
      createQueryBuilder: () => noMonthlyPlan,
    } as unknown as Repository<StoreSubscription>;

    const manager = {
      getRepository: (entity: unknown) =>
        entity === UserStreak ? streakRepository : subscriptionRepository,
      transaction: async (work: (value: unknown) => Promise<unknown>) =>
        work(manager),
    };

    const streakRepository = {
      findOne: jest.fn().mockResolvedValue(streak),
      save: jest.fn(async (value: UserStreak) => value),
      manager,
    } as unknown as Repository<UserStreak>;

    return {
      service: new StreakService(streakRepository, subscriptionRepository),
      streakRepository,
    };
  }

  function tenDayStreak(streakFreezeCount: number) {
    return {
      userId,
      currentDays: 10,
      longestDays: 10,
      lastActivityDate: '2026-09-10',
      lastActivityAt: new Date('2026-09-10T12:00:00.000Z'),
      streakFreezeCount,
      lostStreakDays: 0,
      lostStreakLastDate: null,
    } as UserStreak;
  }

  it('uses freezes automatically when they cover every missed day', async () => {
    const { service } = createService(tenDayStreak(3));

    const streak = await service.getUserStreak(userId, '2026-09-13');

    expect(streak.currentDays).toBe(12);
    expect(streak.streakFreezeCount).toBe(1);
    expect(streak.lastActivityDate).toBe('2026-09-12');
  });

  it('keeps the freezes and remembers a streak they cannot save', async () => {
    const { service } = createService(tenDayStreak(1));

    const streak = await service.getUserStreak(userId, '2026-09-16');

    expect(streak.currentDays).toBe(0);
    expect(streak.streakFreezeCount).toBe(1);
    expect(await service.getRestoreOffer(streak, '2026-09-16')).toEqual({
      lostStreakDays: 10,
      missedDays: 5,
      requiredFreezes: 5,
      availableFreezes: 1,
      restoredStreakDays: 15,
    });
  });

  it('restores a lost streak together with days learned since', async () => {
    const stored = tenDayStreak(0);
    const { service } = createService(stored);

    await service.updateDailyStreak(userId, '2026-09-16');
    stored.streakFreezeCount = 6;

    const streak = await service.restoreLostStreak(userId, 5, '2026-09-16');

    expect(streak.currentDays).toBe(16);
    expect(streak.streakFreezeCount).toBe(1);
    expect(streak.lastActivityDate).toBe('2026-09-16');
    await expect(
      service.restoreLostStreak(userId, 5, '2026-09-16'),
    ).rejects.toThrow('There is no lost streak to restore.');
  });

  it('does not restore without enough freezes', async () => {
    const stored = tenDayStreak(1);
    const { service } = createService(stored);

    await expect(
      service.restoreLostStreak(userId, 5, '2026-09-16'),
    ).rejects.toThrow('You do not have enough Streak Freezes');
    expect(stored.streakFreezeCount).toBe(1);
  });

  it('uses the calendar-date prefix from an ISO activity timestamp', async () => {
    const streak = {
      userId,
      currentDays: 4,
      longestDays: 4,
      lastActivityDate: '2026-09-27',
      lastActivityAt: new Date('2026-09-27T12:00:00.000Z'),
      streakFreezeCount: 0,
    } as UserStreak;
    const { service } = createService(streak);

    const summary = await service.updateDailyStreak(
      userId,
      '2026-09-28T01:30:00.000+06:00',
    );

    expect(summary.currentDays).toBe(5);
    expect(summary.lastActivityDate).toBe('2026-09-28');
    expect(summary.isUpdatedToday).toBe(true);
  });
});
