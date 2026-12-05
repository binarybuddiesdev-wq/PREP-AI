import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIdempotencyKey } from './createIdempotencyKey';

describe('createIdempotencyKey', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns a unique key per call', () => {
    expect(createIdempotencyKey()).not.toBe(createIdempotencyKey());
  });

  it('falls back to random bytes when randomUUID is unavailable', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => bytes.fill(255),
    });

    expect(createIdempotencyKey()).toBe('ff'.repeat(16));
  });
});
