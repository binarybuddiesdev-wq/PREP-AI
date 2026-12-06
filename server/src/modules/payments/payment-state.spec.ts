import { describe, expect, it } from 'vitest';
import { hasPaidAccess, normalizeProviderStatus, resolveEntitledRole } from './payment-state.js';

describe('Razorpay subscription state projection', () => {
  it('grants access only while provider status is active and paid period is current', () => {
    const now = new Date('2026-11-04T12:00:00.000Z');
    expect(
      hasPaidAccess(
        'active',
        new Date('2026-11-03T00:00:00Z'),
        new Date('2026-11-05T00:00:00Z'),
        now
      )
    ).toBe(true);
    expect(hasPaidAccess('active', null, new Date('2026-11-05T00:00:00Z'), now)).toBe(false);
    expect(hasPaidAccess('active', null, new Date('2026-11-04T12:00:00Z'), now)).toBe(false);
    expect(hasPaidAccess('created', null, new Date('2026-11-05T00:00:00Z'), now)).toBe(false);
  });

  it('normalizes unknown provider states to a non-premium status', () => {
    expect(normalizeProviderStatus('active')).toBe('active');
    expect(normalizeProviderStatus('halted')).toBe('halted');
    expect(normalizeProviderStatus('unknown-provider-state')).toBe('unknown');
  });

  it('keeps a cycle-end canceled subscription paid only while its local cancellation period is current', () => {
    const now = new Date('2026-11-04T12:00:00.000Z');
    const start = new Date('2026-11-03T00:00:00Z');
    const end = new Date('2026-11-05T00:00:00Z');

    expect(hasPaidAccess('cancelled', start, end, now, true)).toBe(true);
    expect(hasPaidAccess('cancelled', start, end, now, false)).toBe(false);
    expect(hasPaidAccess('cancelled', start, now, now, true)).toBe(false);
  });
});

describe('entitled role resolution', () => {
  it.each([
    ['USER', true, 'PREMIUM'],
    ['PREMIUM', true, 'PREMIUM'],
    ['ADMIN', true, 'ADMIN'],
    ['PREMIUM', false, 'USER'],
    ['USER', false, 'USER'],
    ['ADMIN', false, 'ADMIN'],
  ])('maps %s with paid access %s to %s', (currentRole, hasPaid, expectedRole) => {
    expect(resolveEntitledRole(currentRole, hasPaid)).toBe(expectedRole);
  });
});
