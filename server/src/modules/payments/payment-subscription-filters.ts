import type { Prisma } from '@/generated/postgresql-client/index.js';

const IN_PROGRESS_STATUSES = [
  'creating',
  'created',
  'authenticated',
  'active',
  'pending',
  'halted',
  'paused',
];
const TERMINAL_STATUSES = ['cancelled', 'completed', 'expired'];

export const inProgressSubscriptionWhere = (
  userId: string,
  now = new Date()
): Prisma.PaymentSubscriptionWhereInput => ({
  userId,
  OR: [
    { status: { in: IN_PROGRESS_STATUSES } },
    { cancelAtPeriodEnd: true, currentEnd: { gt: now } },
  ],
});

export const currentSubscriptionWhere = (
  userId: string,
  now = new Date()
): Prisma.PaymentSubscriptionWhereInput => ({
  userId,
  OR: [
    { status: { notIn: TERMINAL_STATUSES } },
    { cancelAtPeriodEnd: true, currentEnd: { gt: now } },
  ],
});
