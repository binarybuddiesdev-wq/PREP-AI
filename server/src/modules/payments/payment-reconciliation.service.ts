import { Injectable } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { WorkerCron } from '@/common/jobs/worker-cron.decorator.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { RECONCILE_JOB_NAME, RECONCILIATION_BATCH_SIZE } from './payment.constants.js';
import { PaymentEntitlementService } from './payment-entitlement.service.js';
import { isProviderRefusingUs } from './payment-provider-errors.js';
import {
  PaymentSubscriptionService,
  ProviderStateUnknownError,
} from './payment-subscription.service.js';

@Injectable()
export class PaymentReconciliationService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    private readonly jobs: JobQueueService,
    private readonly subscriptions: PaymentSubscriptionService,
    private readonly entitlement: PaymentEntitlementService,
    @InjectPinoLogger(PaymentReconciliationService.name) private readonly logger: PinoLogger
  ) {}

  async processWebhookEvent(userId: string, eventId: string): Promise<void> {
    const event = await this.postgres.withWorkerTenantContext(userId, eventId, (tx) =>
      tx.paymentWebhookEvent.findFirst({ where: { userId, eventId } })
    );
    if (!event || event.processedAt) return;

    const local = await this.postgres.withWorkerTenantContext(userId, eventId, (tx) =>
      tx.paymentSubscription.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey: event.idempotencyKey } },
      })
    );
    if (!local?.razorpaySubscriptionId || local.razorpaySubscriptionId !== event.subscriptionId) {
      throw new Error('Payment webhook does not match a persisted provider subscription');
    }

    await this.subscriptions.syncProviderState(userId, local.id, eventId);

    await this.postgres.withWorkerTenantContext(userId, eventId, (tx) =>
      tx.paymentWebhookEvent.update({
        where: { id: event.id },
        data: { status: 'processed', processedAt: new Date(), failureCode: null },
      })
    );
  }

  @WorkerCron(CronExpression.EVERY_MINUTE)
  async reconcilePendingPayments(): Promise<void> {
    if (!this.postgres.workerClient_) return;
    await this.redispatchPendingEvents();
    await this.syncExpiredSubscriptions();
  }

  private async redispatchPendingEvents(): Promise<void> {
    const pending = await this.postgres.claimPendingPaymentWebhookEvents(RECONCILIATION_BATCH_SIZE);
    for (const event of pending) {
      try {
        await this.jobs.enqueue(
          JOB_QUEUE_NAMES.PAYMENT_RECONCILIATION,
          { idempotencyKey: event.event_id, userId: event.user_id },
          RECONCILE_JOB_NAME,
          true
        );
      } catch (error) {
        await this.postgres.withWorkerTenantContext(event.user_id, event.event_id, (tx) =>
          tx.paymentWebhookEvent.updateMany({
            where: { id: event.id },
            data: { dispatchClaimedAt: null, failureCode: 'DISPATCH_FAILED' },
          })
        );
        this.logger.warn(
          { eventId: event.event_id, err: error },
          'Payment event reconciliation dispatch failed'
        );
      }
    }
  }

  private async syncExpiredSubscriptions(): Promise<void> {
    const expired = await this.postgres.listExpiredPaymentSubscriptions(
      new Date(),
      RECONCILIATION_BATCH_SIZE
    );
    for (const subscription of expired) {
      if (!subscription.razorpay_subscription_id) continue;
      try {
        await this.subscriptions.syncProviderState(
          subscription.user_id,
          subscription.id,
          subscription.id
        );
      } catch (error) {
        await this.rotateExpired(subscription);
        await this.projectEntitlementAfterFailedSync(
          subscription,
          error instanceof ProviderStateUnknownError
        );
        const needsAttention =
          error instanceof ProviderStateUnknownError && isProviderRefusingUs(error.cause);
        this.logger[needsAttention ? 'error' : 'warn'](
          { subscriptionId: subscription.id, err: error },
          needsAttention
            ? 'Razorpay refused our credentials; Premium ends when the renewal grace runs out'
            : 'Expired payment reconciliation failed'
        );
      }
    }
  }

  private async rotateExpired(subscription: { id: string; user_id: string }): Promise<void> {
    try {
      await this.postgres.withWorkerTenantContext(subscription.user_id, subscription.id, (tx) =>
        tx.paymentSubscription.updateMany({
          where: { id: subscription.id },
          data: { updatedAt: new Date() },
        })
      );
    } catch (error) {
      this.logger.warn(
        { subscriptionId: subscription.id, err: error },
        'Could not move a failing subscription behind the others'
      );
    }
  }

  private async projectEntitlementAfterFailedSync(
    subscription: { id: string; user_id: string },
    providerUnreachable: boolean
  ): Promise<void> {
    try {
      await this.entitlement.projectUserEntitlement(
        subscription.user_id,
        subscription.id,
        providerUnreachable ? subscription.id : undefined
      );
    } catch (projectionError) {
      this.logger.error(
        { subscriptionId: subscription.id, err: projectionError },
        'Expired payment entitlement fallback failed'
      );
    }
  }
}
