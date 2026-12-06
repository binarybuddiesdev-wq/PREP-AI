import { describe, expect, it } from 'vitest';
import { createTrustProxyPolicy } from './trust-proxy.js';

describe('createTrustProxyPolicy', () => {
  it('trusts no proxy when no hops are configured', () => {
    expect(createTrustProxyPolicy(0)).toBe(false);
  });

  it('trusts only the configured number of nearest hops', () => {
    const policy = createTrustProxyPolicy(2);
    if (typeof policy !== 'function') throw new Error('Expected a trust function');

    expect([0, 1, 2, 3].map((hopIndex) => policy('10.0.0.1', hopIndex))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
