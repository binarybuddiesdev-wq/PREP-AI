import { describe, expect, it, vi } from 'vitest';
import { PaymentsController, RazorpayWebhookController } from './payments.controller.js';
import { ROLES_KEY } from '@/common/decorators/roles.decorator.js';

describe('payment controllers', () => {
  it('passes authenticated subscription and refund input to the payment services', async () => {
    const subscriptions = {
      startSubscription: vi.fn().mockResolvedValue({ id: 'local_1' }),
      getCurrentSubscription: vi.fn().mockResolvedValue(null),
      cancelCurrentSubscription: vi
        .fn()
        .mockResolvedValue({ id: 'local_1', cancelAtPeriodEnd: true }),
    };
    const refunds = {
      initiateFullRefund: vi.fn().mockResolvedValue({ id: 'refund_1', status: 'pending' }),
    };
    const controller = new PaymentsController(subscriptions as never, refunds as never);
    await expect(
      controller.createSubscription({ plan: 'monthly' }, 'user_1', 'req_1')
    ).resolves.toEqual({
      message: 'Subscription request accepted',
      data: { id: 'local_1' },
    });
    expect(subscriptions.startSubscription).toHaveBeenCalledWith(
      'user_1',
      { plan: 'monthly' },
      'req_1'
    );
    await expect(controller.getCurrentSubscription('user_1')).resolves.toEqual({
      message: 'Current subscription fetched',
      data: null,
    });
    expect(subscriptions.getCurrentSubscription).toHaveBeenCalledWith('user_1');
    await expect(controller.cancelCurrentSubscription('user_1')).resolves.toEqual({
      message: 'Subscription cancellation scheduled',
      data: { id: 'local_1', cancelAtPeriodEnd: true },
    });
    expect(subscriptions.cancelCurrentSubscription).toHaveBeenCalledWith('user_1');
    await expect(controller.refundCharge('charge_1', 'admin_1')).resolves.toEqual({
      message: 'Full refund requested',
      data: { id: 'refund_1', status: 'pending' },
    });
    expect(refunds.initiateFullRefund).toHaveBeenCalledWith('charge_1', 'admin_1');
    expect(Reflect.getMetadata(ROLES_KEY, PaymentsController.prototype.refundCharge)).toEqual([
      'ADMIN',
    ]);
  });

  it('passes raw body and Razorpay headers to the webhook service', async () => {
    const webhooks = { acceptWebhook: vi.fn().mockResolvedValue({ received: true }) };
    const controller = new RazorpayWebhookController(webhooks as never);
    const rawBody = Buffer.from('{}');
    await expect(
      controller.receiveRazorpayWebhook({ rawBody } as never, 'signature', 'evt_1')
    ).resolves.toEqual({ message: 'Razorpay webhook accepted', data: { received: true } });
    expect(webhooks.acceptWebhook).toHaveBeenCalledWith(rawBody, 'signature', 'evt_1');
  });
});
