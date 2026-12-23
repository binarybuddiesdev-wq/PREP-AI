import { Injectable } from '@nestjs/common';
import type { PaymentSubscription, Prisma } from '@/generated/postgresql-client/index.js';
import { appendAuditLog, asAuditLogClient } from '@/modules/audit/audit-log.service.js';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { PaymentEntitlementService } from './payment-entitlement.service.js';
import { epochDate } from './payment-provider-values.js';
import { normalizeProviderStatus } from './payment-state.js';
import { runWithUserLock } from './payment-user-lock.js';
import { RazorpayProvider } from './razorpay-provider.js';

interface IRefundedPayment {
  userId: string;
  razorpayPaymentId: string;
}

// A period's charge is taken around its start; the previous one is at least a month older.
const PERIOD_CHARGE_MARGIN_MS = 3 * 24 * 60 * 60 * 1000;
const ENDED_AT_PROVIDER = ['cancelled', 'completed', 'expired'];

/** A full refund of the current period's charge ends Premium and stops the renewal. */
@Injectable()
export class PaymentRefundAccessService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    private readonly provider: RazorpayProvider,
    private readonly entitlement: PaymentEntitlementService
  ) {}

  /** Safe to repeat; a failure leaves the refund open so reconciliation tries again. */
  async endAccess(payment: IRefundedPayment, workerOperationId?: string): Promise<void> {
    const scope = { userId: payment.userId, workerOperationId };
    const refunded = await runWithUserLock(this.postgres, scope, (tx) =>
      this.findRefundedSubscription(tx, payment)
    );
    if (!refunded) return;
    const { subscription: target, chargedAt } = refunded;
    if (!(await this.paidForCurrentPeriod(target, chargedAt))) return;

    if (target.status !== 'cancelled' || target.cancelAtPeriodEnd) {
      if (target.razorpaySubscriptionId) {
        await this.cancelAtProvider(target.razorpaySubscriptionId);
      }
      await runWithUserLock(this.postgres, scope, async (tx) => {
        await tx.paymentSubscription.update({
          where: { id: target.id },
          data: { status: 'cancelled', cancelAtPeriodEnd: false },
        });
        await appendAuditLog(asAuditLogClient(tx), {
          actorType: 'PROVIDER',
          actorId: 'razorpay',
          subjectUserId: payment.userId,
          action: 'payment.refund_ended_access',
          resourceType: 'payment_subscription',
          resourceId: target.id,
          eventKey: `refund-ended-access:${target.id}`,
        });
      });
    }
    await this.entitlement.projectUserEntitlement(payment.userId, workerOperationId);
  }

  private async findRefundedSubscription(tx: Prisma.TransactionClient, payment: IRefundedPayment) {
    const { userId, razorpayPaymentId } = payment;
    const charge = await tx.paymentCharge.findFirst({ where: { userId, razorpayPaymentId } });
    if (!charge) return null;
    const subscription = await tx.paymentSubscription.findFirst({
      where: { id: charge.subscriptionId, userId },
    });
    return subscription ? { subscription, chargedAt: charge.chargedAt } : null;
  }

  // Our dates lag when a renewal webhook is late, so the provider decides which period is current.
  private async paidForCurrentPeriod(subscription: PaymentSubscription, chargedAt: Date) {
    const remote = subscription.razorpaySubscriptionId
      ? await this.provider.fetchSubscription(subscription.razorpaySubscriptionId)
      : undefined;
    let start = epochDate(remote?.current_start) ?? subscription.currentStart;
    let end = epochDate(remote?.current_end) ?? subscription.currentEnd;
    // An earlier attempt may have cancelled it and failed before recording that; the provider
    // can then report the period as cut short, so our own dates still count.
    if (remote && ENDED_AT_PROVIDER.includes(normalizeProviderStatus(remote.status))) {
      start = subscription.currentStart ?? start;
      end = subscription.currentEnd ?? end;
    }
    // Without dates nothing can be ruled out: fail, so the refund stays open and is retried.
    if (!start || !end) throw new Error('Cannot tell which period the refunded charge paid for');
    return end > new Date() && chargedAt.getTime() >= start.getTime() - PERIOD_CHARGE_MARGIN_MS;
  }

  private async cancelAtProvider(subscriptionId: string): Promise<void> {
    try {
      await this.provider.cancelSubscription(subscriptionId, false);
    } catch (error) {
      // The cancellation may have happened and only the response been lost.
      const remote = await this.provider.fetchSubscription(subscriptionId);
      if (!ENDED_AT_PROVIDER.includes(normalizeProviderStatus(remote.status))) throw error;
    }
  }
}
