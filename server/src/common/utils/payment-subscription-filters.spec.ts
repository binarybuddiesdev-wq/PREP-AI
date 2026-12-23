import { describe, expect, it } from 'vitest';
import {
  currentSubscriptionWhere,
  inProgressSubscriptionWhere,
} from '@/common/utils/payment-subscription-filters.js';

const now = new Date('2026-11-04T00:00:00Z');

describe('payment subscription filters', () => {
  it('should match in-progress statuses or a cancelled-but-paid period for the user', () => {
    expect(inProgressSubscriptionWhere('user_1', now)).toEqual({
      userId: 'user_1',
      OR: [
        {
          status: {
            in: ['creating', 'created', 'authenticated', 'active', 'pending', 'halted', 'paused'],
          },
        },
        { cancelAtPeriodEnd: true, currentEnd: { gt: now } },
      ],
    });
  });

  it('should match any non-terminal status or a cancelled-but-paid period for the user', () => {
    expect(currentSubscriptionWhere('user_1', now)).toEqual({
      userId: 'user_1',
      OR: [
        { status: { notIn: ['cancelled', 'completed', 'expired'] } },
        { cancelAtPeriodEnd: true, currentEnd: { gt: now } },
      ],
    });
  });
});
