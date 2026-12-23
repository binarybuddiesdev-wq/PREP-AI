import { Module } from '@nestjs/common';
import { JobQueueModule } from '@/common/jobs/job-queue.module.js';
import { MetricsModule } from '@/modules/metrics/metrics.module.js';
import { AuditModule } from '@/modules/audit/audit.module.js';
import { PaymentsController, RazorpayWebhookController } from './payments.controller.js';
import { PaymentEntitlementService } from './payment-entitlement.service.js';
import { PaymentReconciliationService } from './payment-reconciliation.service.js';
import { PaymentRefundAccessService } from './payment-refund-access.service.js';
import { PaymentRefundService } from './payment-refund.service.js';
import { PaymentRetentionService } from './payment-retention.service.js';
import { PaymentSubscriptionService } from './payment-subscription.service.js';
import { PaymentWebhookService } from './payment-webhook.service.js';
import { PaymentReconciliationWorker } from './payment-reconciliation.worker.js';
import { RazorpayProvider } from './razorpay-provider.js';

@Module({
  imports: [JobQueueModule, MetricsModule, AuditModule],
  controllers: [PaymentsController, RazorpayWebhookController],
  providers: [
    RazorpayProvider,
    PaymentEntitlementService,
    PaymentSubscriptionService,
    PaymentRefundAccessService,
    PaymentRefundService,
    PaymentWebhookService,
    PaymentReconciliationService,
    PaymentRetentionService,
    PaymentReconciliationWorker,
  ],
})
export class PaymentsModule {}
