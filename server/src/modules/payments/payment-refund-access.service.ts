import { Injectable } from '@nestjs/common';
import type { Prisma } from '@/generated/postgresql-client/index.js';
import { appendAuditLog, asAuditLogClient } from '@/modules/audit/audit-log.service.js';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { PaymentEntitlementService } from './payment-entitlement.service.js';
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
    const target = await runWithUserLock(this.postgres, scope, (tx) =>
      this.findRefundedPeriod(tx, payment)
    );
    if (!target) return;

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

  private async findRefundedPeriod(tx: Prisma.TransactionClient, payment: IRefundedPayment) {
    const { userId, razorpayPaymentId } = payment;
    const charge = await tx.paymentCharge.findFirst({ where: { userId, razorpayPaymentId } });
    if (!charge) return null;
    const subscription = await tx.paymentSubscription.findFirst({
      where: { id: charge.subscriptionId, userId: payment.userId },
    });
    if (!subscription?.currentStart || !subscription.currentEnd) return null;

    const coversNow =
      subscription.currentEnd > new Date() &&
      charge.chargedAt.getTime() >= subscription.currentStart.getTime() - PERIOD_CHARGE_MARGIN_MS;
    return coversNow ? subscription : null;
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
