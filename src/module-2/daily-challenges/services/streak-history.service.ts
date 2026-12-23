import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';

import {
  XpTransaction,
  XpTransactionSource,
} from 'src/module-2/scoring/entities/xp-transaction.entity';
import { DailyLearningActivityLog } from '../entities/daily-learning-activity-log.entity';
import {
  DailyChallengeProgressStatus,
  UserDailyChallengeProgress,
} from '../entities/user-daily-challenge-progress.entity';

const MAX_RANGE_DAYS = 800;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StreakHistoryItem {
  /** Challenge title. Null when the app should label the XP source itself. */
  title: string | null;
  source: XpTransactionSource;
  xp: number;
}

export interface StreakHistoryDay {
  date: string;
  isActive: boolean;
  xp: number;
  items: StreakHistoryItem[];
}

/** Read-only day history for the streak calendar. It never changes a streak. */
@Injectable()
export class StreakHistoryService {
  constructor(
    @InjectRepository(DailyLearningActivityLog)
    private readonly activityLogRepository: Repository<DailyLearningActivityLog>,

    @InjectRepository(XpTransaction)
    private readonly xpTransactionRepository: Repository<XpTransaction>,

    @InjectRepository(UserDailyChallengeProgress)
    private readonly progressRepository: Repository<UserDailyChallengeProgress>,
  ) {}

  async getHistory(
    userId: string,
    from: string,
    to: string,
  ): Promise<{ from: string; to: string; days: StreakHistoryDay[] }> {
    const rangeDays = (Date.parse(to) - Date.parse(from)) / DAY_MS;
    if (!(rangeDays >= 0 && rangeDays <= MAX_RANGE_DAYS)) {
      throw new BadRequestException(
        `The range must be between 0 and ${MAX_RANGE_DAYS} days`,
      );
    }

    const [logs, transactions, challenges] = await Promise.all([
      this.activityLogRepository.find({
        where: { userId, activityDate: Between(from, to) },
        select: { id: true, activityDate: true },
      }),
      this.xpTransactionRepository.find({
        where: { userId, activityDate: Between(from, to) },
        select: { id: true, activityDate: true, source: true, amount: true },
      }),
      this.progressRepository.find({
        where: {
          userId,
          challengeDate: Between(from, to),
          status: In([
            DailyChallengeProgressStatus.COMPLETED,
            DailyChallengeProgressStatus.CLAIMED,
          ]),
        },
        order: { createdAt: 'ASC' },
      }),
    ]);

    const days = new Map<string, StreakHistoryDay>();
    const dayFor = (date: string) => {
      let day = days.get(date);
      if (!day) {
        day = { date, isActive: false, xp: 0, items: [] };
        days.set(date, day);
      }
      return day;
    };

    for (const log of logs) dayFor(log.activityDate).isActive = true;

    for (const challenge of challenges) {
      dayFor(challenge.challengeDate).items.push({
        title: challenge.title,
        source: XpTransactionSource.DAILY_CHALLENGE,
        xp: challenge.rewardXp,
      });
    }

    for (const transaction of transactions) {
      if (!transaction.activityDate) continue;
      const day = dayFor(transaction.activityDate);
      day.xp += transaction.amount;
      // Challenge rewards are already listed by title above.
      if (transaction.source === XpTransactionSource.DAILY_CHALLENGE) continue;

      const existing = day.items.find(
        (item) => item.title === null && item.source === transaction.source,
      );
      if (existing) {
        existing.xp += transaction.amount;
      } else {
        day.items.push({
          title: null,
          source: transaction.source,
          xp: transaction.amount,
        });
      }
    }

    return {
      from,
      to,
      days: [...days.values()].sort((first, second) =>
        first.date.localeCompare(second.date),
      ),
    };
  }
}
