import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { MetricsService } from '@/modules/metrics/metrics.service.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Prisma } from '@/generated/postgresql-client/index.js';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { isUniqueViolation } from '@/common/utils/prisma-errors.js';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import {
  appendAuditLog,
  asAuditLogClient,
  makeSignatureFailureEventKey,
} from '@/modules/audit/audit-log.service.js';
import { RECONCILE_JOB_NAME } from './payment.constants.js';
import { redactProviderError } from './payment-provider-values.js';
import { runWithUserLock } from './payment-user-lock.js';
import { RazorpayProvider } from './razorpay-provider.js';
import type { IRazorpaySubscriptionEvent } from './razorpay-webhook-event.js';
import {
  isUnhandledRazorpayEvent,
  parseRazorpaySubscriptionEvent,
} from './razorpay-webhook-event.js';
import { verifyRazorpayWebhookSignature } from './razorpay-webhook-signature.js';

const MAX_WEBHOOK_EVENT_ID_LENGTH = 200;
const WEBHOOK_EVENT_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
const EVENT_ID_REUSED_MESSAGE = 'Razorpay event ID was already used for a different event';

@Injectable()
export class PaymentWebhookService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    private readonly provider: RazorpayProvider,
    private readonly jobs: JobQueueService,
    private readonly metrics: MetricsService,
    @InjectPinoLogger(PaymentWebhookService.name) private readonly logger: PinoLogger
  ) {}

  async acceptWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    eventId: string | undefined
  ) {
    if (!this.provider.isWebhookConfigured) {
      throw new ServiceUnavailableException(
        'Razorpay webhook processing is not configured on this server'
      );
    }
    const validEventId = requireValidEventId(eventId);
    const verifiedBody = await this.requireValidSignature(rawBody, signature);
    const payload = parseWebhookJson(verifiedBody);
    if (isUnhandledRazorpayEvent(payload)) {
      const { event } = payload as { event: string };
      this.logger.info({ eventType: event.slice(0, 100) }, 'Ignoring unhandled Razorpay event');
      return { received: true };
    }
    const event = parseRazorpaySubscriptionEvent(payload);

    const eventRow = await this.persistEvent(validEventId, event);
    await this.dispatchReconciliation(validEventId, eventRow);
    return { received: true };
  }

  private async requireValidSignature(
    rawBody: Buffer | undefined,
    signature: string | undefined
  ): Promise<Buffer> {
    if (
      rawBody &&
      verifyRazorpayWebhookSignature(rawBody, signature, this.provider.webhookSecret)
    ) {
      return rawBody;
    }

    this.metrics.recordWebhookSignatureFailure('razorpay');
    try {
      await appendAuditLog(asAuditLogClient(this.postgres.client_), {
        actorType: 'ANONYMOUS',
        action: 'webhook.signature_failed',
        resourceType: 'webhook',
        resourceId: 'razorpay',
        eventKey: makeSignatureFailureEventKey('RAZORPAY', 'webhooks/razorpay'),
        details: { provider: 'RAZORPAY', route: 'webhooks/razorpay' },
      });
    } catch (error) {
      this.logger.warn(
        { err: redactProviderError(error) },
        'Could not audit Razorpay signature failure'
      );
    }
    throw new BadRequestException('Invalid Razorpay webhook signature');
  }

  private async persistEvent(eventId: string, event: IRazorpaySubscriptionEvent) {
    try {
      return await runWithUserLock(this.postgres, { userId: event.userId }, (tx) =>
        this.recordEvent(tx, eventId, event)
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;

      // A concurrent delivery of the same event won the insert race.
      const stored = await this.postgres.withTenantContext(event.userId, (tx) =>
        tx.paymentWebhookEvent.findUnique({ where: { eventId } })
      );
      if (!stored || !isSameEvent(stored, event)) {
        throw new BadRequestException(EVENT_ID_REUSED_MESSAGE);
      }
      return stored;
    }
  }

  private async recordEvent(
    tx: Prisma.TransactionClient,
    eventId: string,
    event: IRazorpaySubscriptionEvent
  ) {
    const subscription = await tx.paymentSubscription.findUnique({
      where: {
        userId_idempotencyKey: { userId: event.userId, idempotencyKey: event.idempotencyKey },
      },
    });
    if (!subscription || subscription.razorpayPlanId !== event.planId) {
      throw new BadRequestException('Razorpay event does not match a known subscription request');
    }
    if (
      subscription.razorpaySubscriptionId &&
      subscription.razorpaySubscriptionId !== event.subscriptionId
    ) {
      throw new BadRequestException('Razorpay event subscription ID does not match');
    }
    if (!subscription.razorpaySubscriptionId) {
      await tx.paymentSubscription.update({
        where: { id: subscription.id },
        data: { razorpaySubscriptionId: event.subscriptionId },
      });
    }
    if (event.charge) await this.recordCharge(tx, subscription.id, event, event.charge);

    const prior = await tx.paymentWebhookEvent.findUnique({ where: { eventId } });
    if (prior) {
      if (!isSameEvent(prior, event)) throw new BadRequestException(EVENT_ID_REUSED_MESSAGE);
      return prior;
    }

    const createdEvent = await tx.paymentWebhookEvent.create({
      data: {
        userId: event.userId,
        eventId,
        eventType: event.eventType,
        subscriptionId: event.subscriptionId,
        idempotencyKey: event.idempotencyKey,
        occurredAt: event.eventAt,
      },
    });
    await appendAuditLog(asAuditLogClient(tx), {
      actorType: 'PROVIDER',
      subjectUserId: event.userId,
      action: 'payment.webhook_received',
      resourceType: 'payment_webhook_event',
      resourceId: createdEvent.id,
      eventKey: `payment-webhook:${eventId}`,
      details: { eventType: event.eventType },
    });
    return createdEvent;
  }

  private async recordCharge(
    tx: Prisma.TransactionClient,
    subscriptionId: string,
    event: IRazorpaySubscriptionEvent,
    chargeEvent: NonNullable<IRazorpaySubscriptionEvent['charge']>
  ): Promise<void> {
    const charge = await tx.paymentCharge.upsert({
      where: { razorpayPaymentId: chargeEvent.paymentId },
      create: {
        userId: event.userId,
        subscriptionId,
        razorpaySubscriptionId: event.subscriptionId,
        razorpayPaymentId: chargeEvent.paymentId,
        invoiceId: chargeEvent.invoiceId,
        amountMinor: chargeEvent.amountMinor,
        currency: chargeEvent.currency,
        chargedAt: chargeEvent.chargedAt,
      },
      update: {},
    });
    const isSameCharge =
      charge.userId === event.userId &&
      charge.subscriptionId === subscriptionId &&
      charge.razorpaySubscriptionId === event.subscriptionId &&
      charge.amountMinor === chargeEvent.amountMinor &&
      charge.currency === chargeEvent.currency &&
      charge.chargedAt.getTime() === chargeEvent.chargedAt.getTime() &&
      charge.invoiceId === chargeEvent.invoiceId;
    if (!isSameCharge) {
      throw new BadRequestException('Razorpay payment ID was already used for a different charge');
    }
  }

  private async dispatchReconciliation(
    eventId: string,
    eventRow: { id: string; userId: string }
  ): Promise<void> {
    try {
      await this.jobs.enqueue(
        JOB_QUEUE_NAMES.PAYMENT_RECONCILIATION,
        { idempotencyKey: eventId, userId: eventRow.userId },
        RECONCILE_JOB_NAME,
        true
      );
      await this.postgres.withTenantContext(eventRow.userId, (tx) =>
        tx.paymentWebhookEvent.update({
          where: { id: eventRow.id },
          data: { dispatchClaimedAt: new Date(), attempts: { increment: 1 }, failureCode: null },
        })
      );
    } catch (error) {
      this.logger.error(
        { eventId, err: error },
        'Razorpay event persisted but queue dispatch failed'
      );
      throw new ServiceUnavailableException('Razorpay event was saved and will be retried', {
        cause: error,
      });
    }
  }
}

function requireValidEventId(eventId: string | undefined): string {
  if (
    !eventId ||
    eventId.length > MAX_WEBHOOK_EVENT_ID_LENGTH ||
    !WEBHOOK_EVENT_ID_PATTERN.test(eventId)
  ) {
    throw new BadRequestException('A valid x-razorpay-event-id header is required');
  }
  return eventId;
}

function parseWebhookJson(verifiedBody: Buffer): unknown {
  try {
    return JSON.parse(verifiedBody.toString('utf8')) as unknown;
  } catch {
    throw new BadRequestException('Invalid Razorpay webhook payload');
  }
}

function isSameEvent(
  stored: { userId: string; subscriptionId: string },
  event: IRazorpaySubscriptionEvent
): boolean {
  return stored.userId === event.userId && stored.subscriptionId === event.subscriptionId;
}
