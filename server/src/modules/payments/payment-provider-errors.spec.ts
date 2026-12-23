import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { isProviderStateUnknown } from './payment-provider-errors.js';

describe('isProviderStateUnknown', () => {
  it.each([
    ['a network failure', new Error('ECONNRESET')],
    ['a rate limit', { statusCode: 429 }],
    ['a provider outage', { statusCode: 502 }],
    ['a rejected API key', { statusCode: 401 }],
    ['a key without access', { statusCode: 403 }],
    ['billing that is not configured', new ServiceUnavailableException('not configured')],
  ])('should be true for %s', (_case, error) => {
    expect(isProviderStateUnknown(error)).toBe(true);
  });

  it.each([
    ['a subscription the provider rejects', { statusCode: 400 }],
    ['a subscription that does not exist', { statusCode: 404 }],
  ])('should be false for %s', (_case, error) => {
    expect(isProviderStateUnknown(error)).toBe(false);
  });
});
