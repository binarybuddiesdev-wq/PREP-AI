import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isProviderStateUnknown } from './payment-provider-errors.js';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { PaymentSubscription } from '@/generated/postgresql-client/index.js';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { appendAuditLog, asAuditLogClient } from '@/modules/audit/audit-log.service.js';
import type { CreateSubscriptionInput } from './dto/create-subscription.schema.js';
import { isValidPaymentIdempotencyKey } from './dto/create-subscription.schema.js';
import { PaymentEntitlementService } from './payment-entitlement.service.js';
import { epochDate } from './payment-provider-values.js';
import { toSubscriptionResponse } from './payment-responses.js';
import { normalizeProviderStatus } from './payment-state.js';
import {
  currentSubscriptionWhere,
  inProgressSubscriptionWhere,
} from '@/common/utils/payment-subscription-filters.js';
import { runWithUserLock } from './payment-user-lock.js';
import type { IRazorpaySubscription } from './razorpay-provider.js';
import { ProviderSearchExhaustedError, RazorpayProvider } from './razorpay-provider.js';
import { decideSubscriptionRequest } from './subscription-request.js';

type TSubscriptionResponse = ReturnType<typeof toSubscriptionResponse>;

type TCancellationTarget =
  | { kind: 'already-scheduled'; response: TSubscriptionResponse }
  | { kind: 'cancellable'; subscription: PaymentSubscription };

type TCancelledProviderStatus = 'active' | 'cancelled';

const SUBSCRIPTIONS_NOT_CONFIGURED_MESSAGE =
  'Razorpay subscriptions are not configured on this server';

/** The provider did not answer, so the subscription's real state is unknown. */
export class ProviderStateUnknownError extends Error {
  constructor(cause: unknown) {
    super('Payment provider state could not be fetched', { cause });
  }
}

const ABANDONED_AFTER_MS = 60_000;
const MAX_SYNC_ATTEMPTS = 3;
const SETUP_PENDING_MESSAGE =
  'Subscription setup is pending provider confirmation. Retry with the same Idempotency-Key.';

@Injectable()
export class PaymentSubscriptionService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    private readonly provider: RazorpayProvider,
    private readonly entitlement: PaymentEntitlementService,
    @InjectPinoLogger(PaymentSubscriptionService.name) private readonly logger: PinoLogger
  ) {}

  async startSubscription(userId: string, input: CreateSubscriptionInput, idempotencyKey?: string) {
    if (!isValidPaymentIdempotencyKey(idempotencyKey)) {
      throw new BadRequestException('A valid Idempotency-Key header is required');
    }
    if (!this.provider.isCheckoutConfigured) {
      throw new ServiceUnavailableException({
        message: SUBSCRIPTIONS_NOT_CONFIGURED_MESSAGE,
        code: ERROR_CODES.BILLING_NOT_CONFIGURED,
      });
    }

    try {
      await this.settleAbandonedRequests(userId, idempotencyKey);
    } catch (error) {
      this.logger.error(
        { userId, err: error },
        'Could not settle an abandoned subscription request'
      );
      throw new ServiceUnavailableException(SETUP_PENDING_MESSAGE, { cause: error });
    }

    const local = await this.reserveSubscriptionRequest(userId, input, idempotencyKey);
    const isResumed = !local.created && (await this.claimAbandoned(userId, local.row.id));
    if (!local.created && !isResumed) return toSubscriptionResponse(local.row);

    try {
      const existing = isResumed ? await this.findAtProvider(local.row) : undefined;
      const remote =
        existing ?? (await this.provider.createSubscription(userId, input.plan, idempotencyKey));
      const saved = await this.recordProviderSubscription(userId, local.row.id, remote);
      return toSubscriptionResponse(saved);
    } catch (error) {
      this.logger.error(
        { userId, idempotencyKey, err: error },
        'Razorpay subscription creation did not complete'
      );
      throw new ServiceUnavailableException(SETUP_PENDING_MESSAGE, { cause: error });
    }
  }

  async getCurrentSubscription(userId: string) {
    const row = await this.postgres.withTenantContext(userId, (tx) =>
      tx.paymentSubscription.findFirst({
        where: currentSubscriptionWhere(userId),
        orderBy: { createdAt: 'desc' },
      })
    );
    return row ? toSubscriptionResponse(row) : null;
  }

  async cancelCurrentSubscription(userId: string) {
    if (!this.provider.isCheckoutConfigured) {
      throw new ServiceUnavailableException({
        message: SUBSCRIPTIONS_NOT_CONFIGURED_MESSAGE,
        code: ERROR_CODES.BILLING_NOT_CONFIGURED,
      });
    }

    let response: TSubscriptionResponse;
    try {
      const target = await this.findCancellationTarget(userId);
      response =
        target.kind === 'already-scheduled'
          ? target.response
          : await this.cancelWithProvider(userId, target.subscription);
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      this.logger.error(
        { userId, err: error },
        'Razorpay subscription cancellation did not complete'
      );
      throw new ServiceUnavailableException(
        'Subscription cancellation could not be confirmed. Retry the request.',
        { cause: error }
      );
    }

    try {
      await this.entitlement.projectUserEntitlement(userId);
    } catch (error) {
      this.logger.error(
        { userId, err: error },
        'Subscription cancellation entitlement projection failed'
      );
      throw new ServiceUnavailableException(
        'Cancellation was saved, but Premium status could not be refreshed. Retry the request.',
        { cause: error }
      );
    }
    return response;
  }

  async syncProviderState(
    userId: string,
    localSubscriptionId: string,
    workerOperationId?: string
  ): Promise<void> {
    const scope = { userId, workerOperationId };
    for (let attempt = 1; ; attempt += 1) {
      const subscription = await runWithUserLock(this.postgres, scope, (tx) =>
        tx.paymentSubscription.findUnique({ where: { id: localSubscriptionId } })
      );
      if (!subscription) throw new NotFoundException('Payment subscription was not found');
      const remote = await this.fetchCurrentState(subscription, userId);
      if (await this.applyProviderState(scope, subscription, remote)) break;
      if (attempt === MAX_SYNC_ATTEMPTS) {
        throw new Error('Payment subscription kept changing while it was being synchronised');
      }
    }
    await this.entitlement.projectUserEntitlement(userId, workerOperationId);
  }

  private async fetchCurrentState(subscription: PaymentSubscription, userId: string) {
    if (!subscription.razorpaySubscriptionId) {
      throw new Error('Payment subscription has no provider subscription ID');
    }
    const remote = await this.provider
      .fetchSubscription(subscription.razorpaySubscriptionId)
      .catch((error: unknown) => {
        throw isProviderStateUnknown(error) ? new ProviderStateUnknownError(error) : error;
      });
    assertProviderSubscriptionIdentity(remote, subscription, userId);
    return remote;
  }

  // Writes only if the row is as it was before the fetch, so an older answer never wins.
  private applyProviderState(
    scope: { userId: string; workerOperationId?: string },
    subscription: PaymentSubscription,
    remote: IRazorpaySubscription
  ): Promise<boolean> {
    return runWithUserLock(this.postgres, scope, async (tx) => {
      const remoteEnd = epochDate(remote.current_end) ?? subscription.currentEnd;
      const { count } = await tx.paymentSubscription.updateMany({
        where: { id: subscription.id, updatedAt: subscription.updatedAt },
        data: {
          status: normalizeProviderStatus(remote.status),
          currentStart: epochDate(remote.current_start) ?? subscription.currentStart,
          currentEnd: remoteEnd,
          cancelAtPeriodEnd:
            subscription.cancelAtPeriodEnd && (remoteEnd ?? new Date(0)) > new Date(),
          updatedAt: new Date(),
        },
      });
      return count === 1;
    });
  }

  // A request the provider never answered would otherwise block every later one.
  private async settleAbandonedRequests(userId: string, currentKey: string) {
    const rows = await runWithUserLock(this.postgres, { userId }, (tx) =>
      tx.paymentSubscription.findMany({
        where: {
          userId,
          status: 'creating',
          razorpaySubscriptionId: null,
          idempotencyKey: { not: currentKey },
        },
      })
    );
    for (const row of rows) {
      const claimedAt = await this.claimAbandoned(userId, row.id);
      if (!claimedAt) continue;
      const remote = await this.findAtProvider(row);
      if (remote) {
        await this.recordProviderSubscription(userId, row.id, remote);
        continue;
      }
      // Only if nothing has happened to the row since it was claimed.
      await runWithUserLock(this.postgres, { userId }, (tx) =>
        tx.paymentSubscription.updateMany({
          where: {
            id: row.id,
            userId,
            status: 'creating',
            razorpaySubscriptionId: null,
            updatedAt: claimedAt,
          },
          data: { status: 'expired' },
        })
      );
    }
  }

  // Touching the row makes this caller its only owner until it looks abandoned again.
  private async claimAbandoned(userId: string, localSubscriptionId: string) {
    const claimedAt = new Date();
    const { count } = await runWithUserLock(this.postgres, { userId }, (tx) =>
      tx.paymentSubscription.updateMany({
        where: {
          id: localSubscriptionId,
          userId,
          status: 'creating',
          razorpaySubscriptionId: null,
          updatedAt: { lt: new Date(Date.now() - ABANDONED_AFTER_MS) },
        },
        data: { updatedAt: claimedAt },
      })
    );
    return count === 1 ? claimedAt : null;
  }

  private async findAtProvider(row: PaymentSubscription) {
    try {
      return await this.provider.findSubscriptionByRequest({
        userId: row.userId,
        planId: row.razorpayPlanId,
        idempotencyKey: row.idempotencyKey,
        requestedAt: row.createdAt,
      });
    } catch (error) {
      if (!(error instanceof ProviderSearchExhaustedError)) throw error;
      // Nobody was given a link to an unrecorded subscription, so it cannot be paid.
      this.logger.error(
        { userId: row.userId, subscriptionId: row.id },
        'Could not search all provider subscriptions; reconcile this request manually'
      );
      return undefined;
    }
  }

  private reserveSubscriptionRequest(
    userId: string,
    input: CreateSubscriptionInput,
    idempotencyKey: string
  ) {
    const planId = this.provider.getPlanId(input.plan);
    return runWithUserLock(this.postgres, { userId }, async (tx) => {
      const existing = await tx.paymentSubscription.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey } },
      });
      const decision = decideSubscriptionRequest(existing, idempotencyKey, input.plan);
      if (decision === 'reuse' && existing) return { row: existing, created: false };
      if (decision === 'conflict') {
        throw new ConflictException('Idempotency-Key was already used for another plan');
      }

      const inProgress = await tx.paymentSubscription.findFirst({
        where: inProgressSubscriptionWhere(userId),
      });
      if (inProgress) {
        throw new ConflictException('An existing subscription is already being processed');
      }

      const row = await tx.paymentSubscription.create({
        data: {
          userId,
          idempotencyKey,
          planKey: input.plan,
          razorpayPlanId: planId,
          status: 'creating',
        },
      });
      return { row, created: true };
    });
  }

  private recordProviderSubscription(
    userId: string,
    localSubscriptionId: string,
    remote: IRazorpaySubscription
  ) {
    return runWithUserLock(this.postgres, { userId }, async (tx) => {
      const current = await tx.paymentSubscription.findUnique({
        where: { id: localSubscriptionId },
      });
      if (!current) throw new NotFoundException('Payment subscription was not found');

      // A row expired while the provider was slow takes the real state back.
      const isFirstProviderResponse =
        ['creating', 'expired'].includes(current.status) && !current.razorpaySubscriptionId;
      return tx.paymentSubscription.update({
        where: { id: localSubscriptionId },
        data: isFirstProviderResponse
          ? {
              razorpaySubscriptionId: remote.id,
              shortUrl: remote.short_url ?? null,
              status: normalizeProviderStatus(remote.status),
              currentStart: epochDate(remote.current_start),
              currentEnd: epochDate(remote.current_end),
            }
          : {
              ...(current.razorpaySubscriptionId ? {} : { razorpaySubscriptionId: remote.id }),
              ...(current.shortUrl ? {} : { shortUrl: remote.short_url ?? null }),
            },
      });
    });
  }

  private findCancellationTarget(userId: string): Promise<TCancellationTarget> {
    return runWithUserLock(this.postgres, { userId }, async (tx) => {
      const subscription = await tx.paymentSubscription.findFirst({
        where: currentSubscriptionWhere(userId),
        orderBy: { createdAt: 'desc' },
      });
      if (!subscription) throw new NotFoundException('No current subscription was found');
      if (subscription.cancelAtPeriodEnd) {
        return { kind: 'already-scheduled', response: toSubscriptionResponse(subscription) };
      }
      if (!subscription.razorpaySubscriptionId) {
        throw new ConflictException('Checkout is still being set up; try again shortly');
      }
      return { kind: 'cancellable', subscription };
    });
  }

  // The provider call runs outside any transaction so a slow Razorpay response never holds the
  // user lock or a database connection.
  private async cancelWithProvider(
    userId: string,
    subscription: PaymentSubscription
  ): Promise<TSubscriptionResponse> {
    const atCycleEnd = await this.hasRunningCycle(userId, subscription);
    const { remote, status } = await this.requestProviderCancellation(
      userId,
      subscription,
      atCycleEnd
    );
    return this.recordCancellation({
      userId,
      localSubscriptionId: subscription.id,
      remote,
      status,
      atCycleEnd,
    });
  }

  // Only an active subscription has a paid cycle to run out. A late webhook can leave our row
  // behind, so anything else is confirmed with the provider before ending it at once.
  private async hasRunningCycle(userId: string, subscription: PaymentSubscription) {
    if (subscription.status === 'active') return true;
    const remote = await this.provider.fetchSubscription(subscription.razorpaySubscriptionId!);
    assertProviderSubscriptionIdentity(remote, subscription, userId);
    return normalizeProviderStatus(remote.status) === 'active';
  }

  private async requestProviderCancellation(
    userId: string,
    subscription: PaymentSubscription,
    atCycleEnd: boolean
  ): Promise<{ remote: IRazorpaySubscription; status: TCancelledProviderStatus }> {
    const providerSubscriptionId = subscription.razorpaySubscriptionId!;
    let remote: IRazorpaySubscription;
    try {
      remote = await this.provider.cancelSubscription(providerSubscriptionId, atCycleEnd);
    } catch (cancelError) {
      // The provider may complete cancellation but lose the response. A fetch confirms that
      // ambiguous result without issuing another mutation.
      remote = await this.provider.fetchSubscription(providerSubscriptionId);
      assertProviderSubscriptionIdentity(remote, subscription, userId);
      const confirmedEnd = epochDate(remote.current_end) ?? subscription.currentEnd;
      const isCancellationConfirmed =
        normalizeProviderStatus(remote.status) === 'cancelled' &&
        (!atCycleEnd || (confirmedEnd !== null && confirmedEnd > new Date()));
      if (!isCancellationConfirmed) throw cancelError;
    }

    assertProviderSubscriptionIdentity(remote, subscription, userId);
    const status = normalizeProviderStatus(remote.status);
    // A cycle-end cancel stays active until then; an immediate one must be cancelled now.
    if (status !== 'cancelled' && !(atCycleEnd && status === 'active')) {
      throw new Error('Razorpay returned an unexpected status after cancellation');
    }
    return { remote, status };
  }

  private recordCancellation(input: {
    userId: string;
    localSubscriptionId: string;
    remote: IRazorpaySubscription;
    status: TCancelledProviderStatus;
    atCycleEnd: boolean;
  }): Promise<TSubscriptionResponse> {
    const { userId, localSubscriptionId, remote, status, atCycleEnd } = input;
    return runWithUserLock(this.postgres, { userId }, async (tx) => {
      const current = await tx.paymentSubscription.findFirst({
        where: { id: localSubscriptionId, userId },
      });
      if (!current) throw new NotFoundException('No current subscription was found');
      // A concurrent request already recorded this cancellation after its own provider call.
      if (current.cancelAtPeriodEnd || current.status === 'cancelled') {
        return toSubscriptionResponse(current);
      }

      const saved = await tx.paymentSubscription.update({
        where: { id: current.id },
        data: {
          status,
          currentStart: epochDate(remote.current_start) ?? current.currentStart,
          currentEnd: epochDate(remote.current_end) ?? current.currentEnd,
          cancelAtPeriodEnd: atCycleEnd,
        },
      });
      await appendAuditLog(asAuditLogClient(tx), {
        actorType: 'USER',
        actorId: userId,
        subjectUserId: userId,
        action: 'payment.subscription_cancelled',
        resourceType: 'payment_subscription',
        resourceId: current.id,
        eventKey: `subscription-cancelled:${current.id}`,
      });
      return toSubscriptionResponse(saved);
    });
  }
}

function assertProviderSubscriptionIdentity(
  remote: IRazorpaySubscription,
  local: {
    razorpaySubscriptionId?: string | null;
    razorpayPlanId?: string;
    idempotencyKey?: string;
  },
  userId: string
): void {
  if (
    (local.razorpaySubscriptionId && remote.id !== local.razorpaySubscriptionId) ||
    (local.razorpayPlanId && remote.plan_id !== local.razorpayPlanId) ||
    remote.notes?.['prepai_user_id'] !== userId ||
    (local.idempotencyKey && remote.notes?.['prepai_request_id'] !== local.idempotencyKey)
  ) {
    throw new Error('Razorpay subscription identity did not match the local record');
  }
}
