import type { PinoLogger } from 'nestjs-pino';
import type { JobQueueService } from '../../src/common/jobs/job-queue.service.js';
import type { PrismaPostgresqlService, PrismaService } from '../../src/prisma/prisma.service.js';
import { PaymentEntitlementService } from '../../src/modules/payments/payment-entitlement.service.js';
import { PaymentReconciliationService } from '../../src/modules/payments/payment-reconciliation.service.js';
import { PaymentRefundAccessService } from '../../src/modules/payments/payment-refund-access.service.js';
import { PaymentRefundService } from '../../src/modules/payments/payment-refund.service.js';
import { PaymentRetentionService } from '../../src/modules/payments/payment-retention.service.js';
import { PaymentSubscriptionService } from '../../src/modules/payments/payment-subscription.service.js';
import { PaymentWebhookService } from '../../src/modules/payments/payment-webhook.service.js';
import type { RazorpayProvider } from '../../src/modules/payments/razorpay-provider.js';

// Wires the payment services the way PaymentsModule does, for specs that drive the whole flow.
export function createPaymentsServices(
  mongo: PrismaService,
  postgres: PrismaPostgresqlService,
  provider: RazorpayProvider,
  jobs: JobQueueService,
  logger: PinoLogger
) {
  const entitlement = new PaymentEntitlementService(mongo, postgres);
  const subscriptions = new PaymentSubscriptionService(postgres, provider, entitlement, logger);
  const access = new PaymentRefundAccessService(postgres, provider, entitlement);
  const refunds = new PaymentRefundService(postgres, provider, access, logger);
  const metrics = { recordWebhookSignatureFailure: () => undefined } as never;
  const webhooks = new PaymentWebhookService(postgres, provider, jobs, metrics, logger);
  const reconciliation = new PaymentReconciliationService(
    postgres,
    jobs,
    subscriptions,
    entitlement,
    logger
  );
  const retention = new PaymentRetentionService(postgres, logger);

  return {
    startSubscription: subscriptions.startSubscription.bind(subscriptions),
    getCurrentSubscription: subscriptions.getCurrentSubscription.bind(subscriptions),
    cancelCurrentSubscription: subscriptions.cancelCurrentSubscription.bind(subscriptions),
    initiateFullRefund: refunds.initiateFullRefund.bind(refunds),
    reconcilePendingRefunds: refunds.reconcilePendingRefunds.bind(refunds),
    acceptWebhook: webhooks.acceptWebhook.bind(webhooks),
    processWebhookEvent: reconciliation.processWebhookEvent.bind(reconciliation),
    reconcilePendingPayments: reconciliation.reconcilePendingPayments.bind(reconciliation),
    cleanupExpiredPaymentCharges: retention.cleanupExpiredPaymentCharges.bind(retention),
  };
}
