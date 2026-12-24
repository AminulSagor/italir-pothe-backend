import { BadRequestException } from '@nestjs/common';

import { XpTransactionSource } from 'src/module-2/scoring/entities/xp-transaction.entity';
import { StreakHistoryService } from './streak-history.service';

describe('StreakHistoryService', () => {
  const createService = (
    logs: object[] = [],
    transactions: object[] = [],
    challenges: object[] = [],
  ) =>
    new StreakHistoryService(
      { find: jest.fn().mockResolvedValue(logs) } as never,
      { find: jest.fn().mockResolvedValue(transactions) } as never,
      { find: jest.fn().mockResolvedValue(challenges) } as never,
    );

  it('combines activity, XP and challenge titles by day', async () => {
    const service = createService(
      [{ activityDate: '2026-12-16' }, { activityDate: '2026-12-15' }],
      [
        {
          activityDate: '2026-12-16',
          source: XpTransactionSource.DAILY_CHALLENGE,
          amount: 25,
        },
        {
          activityDate: '2026-12-16',
          source: XpTransactionSource.QUIZ_SESSION,
          amount: 10,
        },
        {
          activityDate: '2026-12-16',
          source: XpTransactionSource.QUIZ_SESSION,
          amount: 15,
        },
      ],
      [{ challengeDate: '2026-12-16', title: 'Sprint', rewardXp: 25 }],
    );

    const { days } = await service.getHistory(
      'user',
      '2026-12-01',
      '2026-12-31',
    );

    expect(days).toEqual([
      { date: '2026-12-15', isActive: true, xp: 0, items: [] },
      {
        date: '2026-12-16',
        isActive: true,
        xp: 50,
        items: [
          {
            title: 'Sprint',
            source: XpTransactionSource.DAILY_CHALLENGE,
            xp: 25,
          },
          { title: null, source: XpTransactionSource.QUIZ_SESSION, xp: 25 },
        ],
      },
    ]);
  });

  it.each([
    ['2026-12-31', '2026-12-01'],
    ['2020-01-01', '2026-12-01'],
  ])('rejects the range %s to %s', async (from, to) => {
    await expect(createService().getHistory('user', from, to)).rejects.toThrow(
      BadRequestException,
    );
  });
});
