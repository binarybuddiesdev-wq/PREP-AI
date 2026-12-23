import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { WorkerCron } from '@/common/jobs/worker-cron.decorator.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { appendAuditLog, asAuditLogClient } from '@/modules/audit/audit-log.service.js';
import { RECONCILIATION_BATCH_SIZE } from './payment.constants.js';
import { epochDate, redactProviderError } from './payment-provider-values.js';
import { PaymentRefundAccessService } from './payment-refund-access.service.js';
import { toRefundResponse } from './payment-responses.js';
import { runWithUserLock } from './payment-user-lock.js';
import type { IRazorpayRefund } from './razorpay-provider.js';
import { RazorpayApiError, RazorpayProvider } from './razorpay-provider.js';

interface IRefundIntent {
  id: string;
  userId: string;
  razorpayPaymentId: string;
  amountMinor: number;
  currency: string;
}

interface IRefundStateUpdate {
  razorpayRefundId?: string;
  status: string;
  failureCode?: string | null;
  providerCreatedAt?: Date | null;
}

const PROVIDER_REJECTED_STATUS_CODE = 400;
const ACCEPTED_REFUND_STATUSES = ['pending', 'processed', 'failed'];

@Injectable()
export class PaymentRefundService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    private readonly provider: RazorpayProvider,
    private readonly access: PaymentRefundAccessService,
    @InjectPinoLogger(PaymentRefundService.name) private readonly logger: PinoLogger
  ) {}

  async initiateFullRefund(chargeId: string, adminUserId: string) {
    if (!this.postgres.client_) {
      throw new ServiceUnavailableException('Payment storage is not available');
    }
    const charge = await this.postgres.withAdminContext(adminUserId, (tx) =>
      tx.paymentCharge.findUnique({ where: { id: chargeId } })
    );
    if (!charge) throw new NotFoundException('Captured payment charge was not found');

    const intent = await this.saveRefundIntent(charge.id, charge.userId, adminUserId);
    if (intent.status !== 'requested' || intent.razorpayRefundId) return toRefundResponse(intent);

    let remote: IRazorpayRefund | null;
    try {
      remote = await this.requestFullRefund(intent);
    } catch (error) {
      this.logger.warn(
        { refundId: intent.id, err: redactProviderError(error) },
        'Razorpay refund request did not return a result'
      );
      throw new ServiceUnavailableException(
        'Refund request is saved and will be retried with the same provider idempotency key',
        { cause: error }
      );
    }
    if (!remote) {
      throw new ServiceUnavailableException(
        'Refund request is saved and will be retried when Razorpay can accept it'
      );
    }

    return toRefundResponse(await this.recordProviderRefund(intent, remote));
  }

  @WorkerCron(CronExpression.EVERY_MINUTE)
  async reconcilePendingRefunds(): Promise<void> {
    if (!this.postgres.workerClient_) return;
    const pending = await this.postgres.claimPendingPaymentRefunds(RECONCILIATION_BATCH_SIZE);
    for (const row of pending) {
      await this.reconcileRefund({
        id: row.id,
        userId: row.user_id,
        razorpayPaymentId: row.razorpay_payment_id,
        razorpayRefundId: row.razorpay_refund_id,
        amountMinor: row.amount_minor,
        currency: row.currency,
      });
    }
  }

  private saveRefundIntent(chargeId: string, chargeOwnerId: string, adminUserId: string) {
    return runWithUserLock(this.postgres, { userId: chargeOwnerId }, async (tx) => {
      const ownedCharge = await tx.paymentCharge.findFirst({
        where: { id: chargeId, userId: chargeOwnerId },
      });
      if (!ownedCharge) throw new NotFoundException('Captured payment charge was not found');
      const existing = await tx.paymentRefund.findUnique({ where: { chargeId: ownedCharge.id } });
      if (existing) return existing;

      const refund = await tx.paymentRefund.create({
        data: {
          chargeId: ownedCharge.id,
          userId: ownedCharge.userId,
          initiatedByUserId: adminUserId,
          razorpayPaymentId: ownedCharge.razorpayPaymentId,
          amountMinor: ownedCharge.amountMinor,
          currency: ownedCharge.currency,
          status: 'requested',
        },
      });
      await appendAuditLog(asAuditLogClient(tx), {
        actorType: 'ADMIN',
        actorId: adminUserId,
        subjectUserId: ownedCharge.userId,
        action: 'payment.refund_requested',
        resourceType: 'payment_refund',
        resourceId: refund.id,
        eventKey: `payment-refund-requested:${refund.id}`,
        details: {
          chargeId: ownedCharge.id,
          amountMinor: refund.amountMinor,
          currency: refund.currency,
        },
      });
      return refund;
    });
  }

  private async reconcileRefund(
    intent: IRefundIntent & { razorpayRefundId: string | null }
  ): Promise<void> {
    try {
      const remote = intent.razorpayRefundId
        ? await this.provider.fetchRefund(intent.razorpayRefundId)
        : await this.requestFullRefund(intent, intent.id);
      if (!remote) return;
      await this.recordProviderRefund(intent, remote, intent.id);
    } catch (error) {
      await this.rescheduleReconciliation(intent);
      this.logger.warn(
        { refundId: intent.id, err: redactProviderError(error) },
        'Pending Razorpay refund reconciliation failed'
      );
    }
  }

  private async rescheduleReconciliation(
    intent: IRefundIntent & { razorpayRefundId: string | null }
  ): Promise<void> {
    try {
      await this.updateRefundState(
        intent.userId,
        intent.id,
        {
          status: intent.razorpayRefundId ? 'pending' : 'requested',
          failureCode: 'RECONCILIATION_RETRY',
        },
        intent.id
      );
    } catch (stateError) {
      this.logger.warn(
        { refundId: intent.id, err: redactProviderError(stateError) },
        'Could not reschedule pending Razorpay refund reconciliation'
      );
    }
  }

  private async recordProviderRefund(
    intent: IRefundIntent,
    remote: IRazorpayRefund,
    workerOperationId?: string
  ) {
    assertRefundMatchesIntent(remote, intent);
    // Before the refund is marked done, so a failure here is retried.
    if (remote.status === 'processed') {
      await this.access.endAccess(intent, workerOperationId);
    }
    return this.updateRefundState(
      intent.userId,
      intent.id,
      {
        razorpayRefundId: remote.id,
        status: remote.status,
        failureCode: null,
        providerCreatedAt: epochDate(remote.created_at),
      },
      workerOperationId
    );
  }

  private updateRefundState(
    userId: string,
    refundId: string,
    data: IRefundStateUpdate,
    workerOperationId?: string
  ) {
    return runWithUserLock(this.postgres, { userId, workerOperationId }, async (tx) => {
      const saved = await tx.paymentRefund.update({
        where: { id: refundId },
        data: { ...data, reconcileClaimedAt: null, updatedAt: new Date() },
      });
      await appendAuditLog(asAuditLogClient(tx), {
        actorType: 'PROVIDER',
        actorId: 'razorpay',
        subjectUserId: userId,
        action: 'payment.refund_state_changed',
        resourceType: 'payment_refund',
        resourceId: refundId,
        eventKey: `payment-refund-state:${refundId}:${data.status}:${data.razorpayRefundId ?? 'unlinked'}`,
        details: {
          status: data.status,
          ...(data.razorpayRefundId ? { providerRefundId: data.razorpayRefundId } : {}),
        },
      });
      return saved;
    });
  }

  private async requestFullRefund(
    intent: IRefundIntent,
    workerOperationId?: string
  ): Promise<IRazorpayRefund | null> {
    try {
      return await this.provider.refundPayment(intent.razorpayPaymentId, intent.id);
    } catch (error) {
      if (
        !(error instanceof RazorpayApiError) ||
        error.statusCode !== PROVIDER_REJECTED_STATUS_CODE
      ) {
        throw error;
      }

      const priorFullRefund = await this.findExistingFullRefund(intent);
      if (priorFullRefund) return priorFullRefund;

      // Razorpay can reject a refund temporarily (for example, while funds are unavailable).
      // Keep the same intent/key and let the worker retry fairly.
      await this.updateRefundState(
        intent.userId,
        intent.id,
        { status: 'requested', failureCode: 'PROVIDER_RETRYABLE' },
        workerOperationId
      );
      return null;
    }
  }

  private async findExistingFullRefund(
    intent: IRefundIntent
  ): Promise<IRazorpayRefund | undefined> {
    let existingRefunds: IRazorpayRefund[];
    try {
      existingRefunds = await this.provider.fetchRefundsForPayment(intent.razorpayPaymentId);
    } catch (fetchError) {
      throw new ServiceUnavailableException('Razorpay refund state could not be checked', {
        cause: fetchError,
      });
    }
    return existingRefunds.find(
      (refund) =>
        refund.payment_id === intent.razorpayPaymentId &&
        refund.amount === intent.amountMinor &&
        refund.currency === intent.currency
    );
  }
}

function assertRefundMatchesIntent(
  remote: IRazorpayRefund,
  local: { razorpayPaymentId: string; amountMinor: number; currency: string }
): void {
  if (
    !remote.id ||
    remote.payment_id !== local.razorpayPaymentId ||
    remote.amount !== local.amountMinor ||
    remote.currency !== local.currency ||
    !ACCEPTED_REFUND_STATUSES.includes(remote.status)
  ) {
    throw new ServiceUnavailableException(
      'Razorpay returned a refund that does not match the saved charge'
    );
  }
}
