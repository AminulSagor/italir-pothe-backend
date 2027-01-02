import { type EntityManager, IsNull, MoreThan } from 'typeorm';

import type { ExamCreditGrant } from '../entities/exam-credit-grant.base';

type GrantEntity = new () => ExamCreditGrant;

/** Credits the user can spend now. */
export const countCredits = async (
  entity: GrantEntity,
  userId: string,
  manager: EntityManager,
): Promise<number> => {
  const total = await manager
    .getRepository(entity)
    .sum('remainingCredits', { userId, refundHold: false });
  return Number(total ?? 0);
};

/** Uses one credit. Returns the purchase it came from, or null without one. */
export const takeCredit = async (
  entity: GrantEntity,
  userId: string,
  manager: EntityManager,
): Promise<string | null> => {
  // Oldest purchase first; one waiting for a refund is used last.
  const repository = manager.getRepository(entity);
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
  return grant.id;
};

/** Nothing to give back when the store already refunded the purchase. */
export const returnCredit = async (
  entity: GrantEntity,
  grantId: string,
  manager: EntityManager,
): Promise<void> => {
  await manager
    .getRepository(entity)
    .update(
      { id: grantId, revokedAt: IsNull() },
      { remainingCredits: () => '"remainingCredits" + 1' },
    );
};
