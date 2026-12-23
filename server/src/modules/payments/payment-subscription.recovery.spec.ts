import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentSubscriptionService } from './payment-subscription.service.js';
import { ProviderSearchExhaustedError } from './razorpay-provider.js';

const tx = vi.hoisted(() => ({
  paymentSubscription: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  $executeRaw: vi.fn(),
}));

vi.mock('./payment-user-lock.js', () => ({
  runWithUserLock: (_postgres: unknown, _scope: unknown, work: (client: unknown) => unknown) =>
    work(tx),
}));
vi.mock('@/modules/audit/audit-log.service.js', () => ({
  appendAuditLog: vi.fn(),
  asAuditLogClient: vi.fn(),
}));

const abandoned = {
  id: 'local_1',
  userId: 'user_1',
  idempotencyKey: 'key-abandoned-1',
  planKey: 'monthly',
  razorpayPlanId: 'plan_m',
  razorpaySubscriptionId: null,
  status: 'creating',
  cancelAtPeriodEnd: false,
  currentStart: null,
  currentEnd: null,
  shortUrl: null,
  createdAt: new Date(Date.now() - 600_000),
  updatedAt: new Date(Date.now() - 600_000),
};

const remote = {
  id: 'sub_remote',
  plan_id: 'plan_m',
  status: 'created',
  short_url: 'https://rzp.io/x',
  notes: { prepai_user_id: 'user_1', prepai_request_id: 'key-abandoned-1' },
};

describe('recovering a subscription request the provider never answered', () => {
  const provider = {
    isCheckoutConfigured: true,
    getPlanId: vi.fn(() => 'plan_m'),
    createSubscription: vi.fn(),
    findSubscriptionByRequest: vi.fn(),
    cancelSubscription: vi.fn(),
    fetchSubscription: vi.fn(),
  };
  const entitlement = { projectUserEntitlement: vi.fn() };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const service = new PaymentSubscriptionService(
    {} as never,
    provider as never,
    entitlement as never,
    logger as never
  );
  const start = (key: string) => service.startSubscription('user_1', { plan: 'monthly' }, key);

  beforeEach(() => {
    vi.clearAllMocks();
    tx.paymentSubscription.findMany.mockResolvedValue([]);
    tx.paymentSubscription.findFirst.mockResolvedValue(null);
    tx.paymentSubscription.findUnique.mockImplementation(async ({ where }) =>
      where.id || where.userId_idempotencyKey.idempotencyKey === abandoned.idempotencyKey
        ? abandoned
        : null
    );
    tx.paymentSubscription.updateMany.mockResolvedValue({ count: 1 });
    tx.paymentSubscription.update.mockImplementation(async ({ data }) => ({
      ...abandoned,
      ...data,
    }));
    tx.paymentSubscription.create.mockImplementation(async ({ data }) => ({
      ...abandoned,
      ...data,
      id: 'local_2',
    }));
    provider.createSubscription.mockResolvedValue(remote);
  });

  it('should adopt the subscription the provider did create', async () => {
    provider.findSubscriptionByRequest.mockResolvedValue(remote);

    await start(abandoned.idempotencyKey);

    expect(provider.createSubscription).not.toHaveBeenCalled();
    expect(tx.paymentSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ razorpaySubscriptionId: 'sub_remote' }),
      })
    );
  });

  it('should create it when the provider has none', async () => {
    provider.findSubscriptionByRequest.mockResolvedValue(undefined);

    await start(abandoned.idempotencyKey);

    expect(provider.createSubscription).toHaveBeenCalledOnce();
  });

  it('should leave a request that may still be in flight alone', async () => {
    tx.paymentSubscription.updateMany.mockResolvedValue({ count: 0 });

    await start(abandoned.idempotencyKey);

    expect(provider.findSubscriptionByRequest).not.toHaveBeenCalled();
    expect(provider.createSubscription).not.toHaveBeenCalled();
  });

  it('should expire an abandoned request so a new one can be made', async () => {
    tx.paymentSubscription.findMany.mockResolvedValue([abandoned]);
    provider.findSubscriptionByRequest.mockResolvedValue(undefined);
    provider.createSubscription.mockResolvedValue({
      ...remote,
      notes: { prepai_user_id: 'user_1', prepai_request_id: 'key-second-22' },
    });

    await start('key-second-22');

    expect(tx.paymentSubscription.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'expired' } })
    );
    expect(provider.createSubscription).toHaveBeenCalledOnce();
  });

  it.each(['created', 'authenticated', 'pending', 'halted', 'paused'])(
    'should let a %s subscription be cancelled immediately',
    async (status) => {
      const current = { ...abandoned, status, razorpaySubscriptionId: 'sub_remote' };
      tx.paymentSubscription.findFirst.mockResolvedValue(current);
      provider.fetchSubscription.mockResolvedValue({ ...remote, status });
      provider.cancelSubscription.mockResolvedValue({ ...remote, status: 'cancelled' });

      await service.cancelCurrentSubscription('user_1');

      expect(provider.cancelSubscription).toHaveBeenCalledWith('sub_remote', false);
      expect(tx.paymentSubscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'cancelled', cancelAtPeriodEnd: false }),
        })
      );
    }
  );

  it('should not cancel a checkout that has no provider subscription yet', async () => {
    tx.paymentSubscription.findFirst.mockResolvedValue(abandoned);

    await expect(service.cancelCurrentSubscription('user_1')).rejects.toThrow(ConflictException);
  });

  it('should not expire a row another request has since moved on', async () => {
    tx.paymentSubscription.findMany.mockResolvedValue([abandoned]);
    provider.findSubscriptionByRequest.mockResolvedValue(undefined);
    tx.paymentSubscription.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    provider.createSubscription.mockResolvedValue({
      ...remote,
      notes: { prepai_user_id: 'user_1', prepai_request_id: 'key-second-22' },
    });

    await start('key-second-22');

    expect(tx.paymentSubscription.updateMany).toHaveBeenLastCalledWith({
      where: expect.objectContaining({
        status: 'creating',
        razorpaySubscriptionId: null,
        updatedAt: expect.any(Date),
      }),
      data: { status: 'expired' },
    });
  });

  it('should restore a locally expired row when the provider answers late', async () => {
    tx.paymentSubscription.findUnique.mockImplementation(async ({ where }) =>
      where.id ? { ...abandoned, status: 'expired' } : null
    );
    provider.createSubscription.mockResolvedValue({
      ...remote,
      notes: { prepai_user_id: 'user_1', prepai_request_id: 'key-second-22' },
    });

    await start('key-second-22');

    expect(tx.paymentSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ razorpaySubscriptionId: 'sub_remote', status: 'created' }),
      })
    );
  });

  it('should not block the user for good when the provider list is too long to search', async () => {
    provider.findSubscriptionByRequest.mockRejectedValue(new ProviderSearchExhaustedError());

    await start(abandoned.idempotencyKey);

    expect(logger.error).toHaveBeenCalled();
    expect(provider.createSubscription).toHaveBeenCalledOnce();
  });

  const cancelling = (providerStatus: string, afterCancel: string) => {
    tx.paymentSubscription.findFirst.mockResolvedValue({
      ...abandoned,
      status: 'created',
      razorpaySubscriptionId: 'sub_remote',
    });
    provider.fetchSubscription.mockResolvedValue({ ...remote, status: providerStatus });
    provider.cancelSubscription.mockResolvedValue({ ...remote, status: afterCancel });
  };

  it('should keep a period just paid for when our row has not caught up', async () => {
    cancelling('active', 'active');

    await service.cancelCurrentSubscription('user_1');

    expect(provider.cancelSubscription).toHaveBeenCalledWith('sub_remote', true);
  });

  it('should not report an immediate cancellation the provider did not make', async () => {
    cancelling('created', 'active');
    provider.fetchSubscription.mockResolvedValue({ ...remote, status: 'created' });

    await expect(service.cancelCurrentSubscription('user_1')).rejects.toThrow();

    expect(tx.paymentSubscription.update).not.toHaveBeenCalled();
  });
});
