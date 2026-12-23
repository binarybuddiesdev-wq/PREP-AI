import { Injectable } from '@nestjs/common';
import type { Prisma } from '@/generated/postgresql-client/index.js';
import { PrismaPostgresqlService, PrismaService } from '@/prisma/prisma.service.js';
import { appendAuditLog, asAuditLogClient } from '@/modules/audit/audit-log.service.js';
import { isUniqueViolation } from '@/common/utils/prisma-errors.js';
import { hasPaidAccess, resolveEntitledRole } from './payment-state.js';
import { runWithUserLock } from './payment-user-lock.js';

interface IEntitlementProjection {
  hasPaid: boolean;
  // Paid access rests only on the renewal grace: it may be kept, never granted.
  graceOnly: boolean;
  latestPeriodEnd: string | undefined;
}

@Injectable()
export class PaymentEntitlementService {
  constructor(
    private readonly mongo: PrismaService,
    private readonly postgres: PrismaPostgresqlService
  ) {}

  async projectUserEntitlement(
    userId: string,
    workerOperationId?: string,
    unreachableSubscriptionId?: string
  ): Promise<void> {
    await runWithUserLock(this.postgres, { userId, workerOperationId }, async (tx) => {
      const projection = await this.calculateProjection(userId, tx, unreachableSubscriptionId);
      await this.applyProjection(userId, projection, tx);
    });
  }

  private async calculateProjection(
    userId: string,
    tx: Prisma.TransactionClient,
    unreachableSubscriptionId?: string
  ): Promise<IEntitlementProjection> {
    const subscriptions = await tx.paymentSubscription.findMany({
      where: { userId },
      select: {
        id: true,
        status: true,
        currentStart: true,
        currentEnd: true,
        cancelAtPeriodEnd: true,
      },
    });
    const now = new Date();
    const isPaid = (withGrace: boolean) =>
      subscriptions.some((subscription) =>
        hasPaidAccess(
          subscription.status,
          subscription.currentStart,
          subscription.currentEnd,
          now,
          subscription.cancelAtPeriodEnd,
          withGrace && subscription.id === unreachableSubscriptionId
        )
      );
    const hasPaid = isPaid(true);
    const graceOnly = hasPaid && !isPaid(false);
    const latestPeriodEnd = subscriptions
      .map(({ currentEnd }) => currentEnd?.toISOString() ?? '')
      .sort()
      .at(-1);

    return { hasPaid, graceOnly, latestPeriodEnd };
  }

  private async applyProjection(
    userId: string,
    projection: IEntitlementProjection,
    tx: Prisma.TransactionClient
  ): Promise<void> {
    const user = await this.mongo.user.findUnique({
      where: { clerkUserId: userId },
      select: { id: true, role: true },
    });
    if (!user) throw new Error('Subscription owner profile is not available for role projection');

    // Earlier versions filed these under the Clerk id, where the inbox never looks.
    await this.mongo.inAppNotification.updateMany({
      where: { userId },
      data: { userId: user.id },
    });

    if (projection.graceOnly) return;

    const nextRole = resolveEntitledRole(user.role, projection.hasPaid);
    if (nextRole === user.role) return;

    const periodKey = projection.latestPeriodEnd ?? 'unknown';
    await appendAuditLog(asAuditLogClient(tx), {
      actorType: 'SYSTEM',
      actorId: 'payment_entitlement_projection',
      subjectUserId: userId,
      action: 'user.role_projection_requested',
      resourceType: 'user',
      resourceId: userId,
      eventKey: `user-role:${userId}:${nextRole}:${periodKey}`,
      details: { fromRole: user.role, toRole: nextRole },
    });

    await this.notifyRoleChange({ clerkUserId: userId, userId: user.id, nextRole, periodKey });
    await this.mongo.user.update({ where: { clerkUserId: userId }, data: { role: nextRole } });
  }

  private async notifyRoleChange(input: {
    clerkUserId: string;
    userId: string;
    nextRole: string;
    periodKey: string;
  }): Promise<void> {
    const { clerkUserId, userId, nextRole, periodKey } = input;
    const isPremium = nextRole === 'PREMIUM';
    try {
      await this.mongo.inAppNotification.create({
        data: {
          userId,
          idempotencyKey: `subscription-role:${clerkUserId}:${nextRole}:${periodKey}`,
          category: 'billing',
          title: isPremium ? 'Premium is active' : 'Premium access ended',
          body: isPremium
            ? 'Your subscription is active. Premium features are now available.'
            : 'Your paid subscription period has ended.',
        },
      });
    } catch (error) {
      // A repeated projection for the same period already created this notification.
      if (!isUniqueViolation(error)) throw error;
    }
  }
}
