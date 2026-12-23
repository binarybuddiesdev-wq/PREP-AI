import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentRefundAccessService } from './payment-refund-access.service.js';

const tx = vi.hoisted(() => ({
  paymentCharge: { findFirst: vi.fn() },
  paymentSubscription: { findFirst: vi.fn(), update: vi.fn() },
  $executeRaw: vi.fn(),
}));
const audit = vi.hoisted(() => vi.fn());

vi.mock('./payment-user-lock.js', () => ({
  runWithUserLock: (_postgres: unknown, _scope: unknown, work: (client: unknown) => unknown) =>
    work(tx),
}));
vi.mock('@/modules/audit/audit-log.service.js', () => ({
  appendAuditLog: audit,
  asAuditLogClient: vi.fn(),
}));

const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const subscription = {
  id: 'local_1',
  status: 'active',
  cancelAtPeriodEnd: false,
  currentStart: daysAgo(10),
  currentEnd: daysAgo(-20),
  razorpaySubscriptionId: 'sub_1',
};

const providerPeriod = (startedDaysAgo: number, endsDaysAgo: number) => ({
  status: 'active',
  current_start: Math.floor(daysAgo(startedDaysAgo).getTime() / 1000),
  current_end: Math.floor(daysAgo(endsDaysAgo).getTime() / 1000),
});

describe('ending access for a full refund', () => {
  const provider = { cancelSubscription: vi.fn(), fetchSubscription: vi.fn() };
  const entitlement = { projectUserEntitlement: vi.fn() };
  const service = new PaymentRefundAccessService(
    {} as never,
    provider as never,
    entitlement as never
  );
  const refund = () => service.endAccess({ userId: 'user_1', razorpayPaymentId: 'pay_1' });

  beforeEach(() => {
    vi.clearAllMocks();
    tx.paymentCharge.findFirst.mockResolvedValue({
      subscriptionId: 'local_1',
      chargedAt: daysAgo(10),
    });
    tx.paymentSubscription.findFirst.mockResolvedValue(subscription);
    provider.cancelSubscription.mockResolvedValue({ status: 'cancelled' });
    provider.fetchSubscription.mockResolvedValue(providerPeriod(10, -20));
  });

  it('should cancel at once, record it and drop Premium', async () => {
    await refund();

    expect(provider.cancelSubscription).toHaveBeenCalledWith('sub_1', false);
    expect(tx.paymentSubscription.update).toHaveBeenCalledWith({
      where: { id: 'local_1' },
      data: { status: 'cancelled', cancelAtPeriodEnd: false },
    });
    expect(audit).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ action: 'payment.refund_ended_access' })
    );
    expect(entitlement.projectUserEntitlement).toHaveBeenCalledWith('user_1', undefined);
  });

  it('should leave access alone for a charge of an earlier period', async () => {
    tx.paymentCharge.findFirst.mockResolvedValue({
      subscriptionId: 'local_1',
      chargedAt: daysAgo(40),
    });

    await refund();

    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(tx.paymentSubscription.update).not.toHaveBeenCalled();
  });

  it('should only reapply the role when the subscription already ended', async () => {
    tx.paymentSubscription.findFirst.mockResolvedValue({ ...subscription, status: 'cancelled' });

    await refund();

    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(entitlement.projectUserEntitlement).toHaveBeenCalledOnce();
  });

  it('should fail, to be retried, while the provider has not cancelled', async () => {
    provider.cancelSubscription.mockRejectedValue(new Error('timeout'));
    provider.fetchSubscription.mockResolvedValue({ status: 'active' });

    await expect(refund()).rejects.toThrow('timeout');

    expect(tx.paymentSubscription.update).not.toHaveBeenCalled();
  });

  it('should end access for a renewal our row has not heard about yet', async () => {
    tx.paymentSubscription.findFirst.mockResolvedValue({
      ...subscription,
      currentStart: daysAgo(31),
      currentEnd: daysAgo(1),
    });
    tx.paymentCharge.findFirst.mockResolvedValue({
      subscriptionId: 'local_1',
      chargedAt: daysAgo(1),
    });
    provider.fetchSubscription.mockResolvedValue(providerPeriod(1, -29));

    await refund();

    expect(provider.cancelSubscription).toHaveBeenCalledWith('sub_1', false);
  });

  it('should fail, to be retried, when the period cannot be checked', async () => {
    provider.fetchSubscription.mockRejectedValue(new Error('provider down'));

    await expect(refund()).rejects.toThrow('provider down');

    expect(provider.cancelSubscription).not.toHaveBeenCalled();
  });

  it('should still record the end when a retry finds the provider already cancelled', async () => {
    provider.fetchSubscription.mockResolvedValue({
      ...providerPeriod(10, 0.001),
      status: 'cancelled',
    });
    provider.cancelSubscription.mockRejectedValue(new Error('already cancelled'));

    await refund();

    expect(tx.paymentSubscription.update).toHaveBeenCalled();
  });
});
