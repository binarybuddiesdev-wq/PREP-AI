import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentEntitlementService } from './payment-entitlement.service.js';

const tx = vi.hoisted(() => ({
  paymentSubscription: { findMany: vi.fn() },
  $executeRaw: vi.fn(),
}));

vi.mock('./payment-user-lock.js', () => ({
  runWithUserLock: (_postgres: unknown, _scope: unknown, work: (client: unknown) => unknown) =>
    work(tx),
}));

const HOUR_MS = 3_600_000;

describe('PaymentEntitlementService renewal grace', () => {
  const mongo = {
    user: { findUnique: vi.fn(), update: vi.fn() },
    inAppNotification: { create: vi.fn(), updateMany: vi.fn() },
  };
  const service = new PaymentEntitlementService(mongo as never, {} as never);

  const periodEnded = (hoursAgo: number, cancelAtPeriodEnd = false) =>
    tx.paymentSubscription.findMany.mockResolvedValue([
      {
        id: 'sub_1',
        status: 'active',
        currentStart: new Date(Date.now() - 720 * HOUR_MS),
        currentEnd: new Date(Date.now() - hoursAgo * HOUR_MS),
        cancelAtPeriodEnd,
      },
    ]);

  beforeEach(() => {
    vi.clearAllMocks();
    mongo.user.findUnique.mockResolvedValue({ role: 'PREMIUM' });
  });

  it('should file the billing notification under the id the inbox reads', async () => {
    mongo.user.findUnique.mockResolvedValue({ id: 'mongo_1', role: 'PREMIUM' });
    periodEnded(1);
    tx.$executeRaw.mockResolvedValue(1);

    await service.projectUserEntitlement('user_1');

    expect(mongo.inAppNotification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'mongo_1' }),
    });
    expect(mongo.inAppNotification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user_1' },
      data: { userId: 'mongo_1' },
    });
  });

  it('should keep Premium inside 24 hours when the provider could not be reached', async () => {
    periodEnded(23);

    await service.projectUserEntitlement('user_1', undefined, 'sub_1');

    expect(mongo.user.update).not.toHaveBeenCalled();
  });

  it('should never grant Premium on the strength of the grace period', async () => {
    mongo.user.findUnique.mockResolvedValue({ role: 'USER' });
    periodEnded(1);

    await service.projectUserEntitlement('user_1', undefined, 'sub_1');

    expect(mongo.user.update).not.toHaveBeenCalled();
  });

  it.each([
    ['the grace period has passed', 25, false, 'sub_1'],
    ['cancellation was requested', 1, true, 'sub_1'],
    ['the provider state is known', 1, false, undefined],
    ['another subscription was unreachable', 1, false, 'sub_2'],
  ])('should end Premium when %s', async (_reason, hoursAgo, cancelled, unreachableId) => {
    periodEnded(hoursAgo, cancelled);

    await service.projectUserEntitlement('user_1', undefined, unreachableId);

    expect(mongo.user.update).toHaveBeenCalledWith({
      where: { clerkUserId: 'user_1' },
      data: { role: 'USER' },
    });
  });
});
