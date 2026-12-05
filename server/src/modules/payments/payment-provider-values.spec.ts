import { describe, expect, it } from 'vitest';
import { epochDate, redactProviderError } from './payment-provider-values.js';
import { RazorpayApiError } from './razorpay-provider.js';

describe('epochDate', () => {
  it('should convert positive epoch seconds to a date', () => {
    expect(epochDate(1_793_793_600)?.toISOString()).toBe('2026-11-04T12:00:00.000Z');
  });

  it.each([null, undefined, 0, -1, Number.NaN])('should return null for %s', (value) => {
    expect(epochDate(value)).toBeNull();
  });
});

describe('redactProviderError', () => {
  it('should expose only the safe fields of a Razorpay error', () => {
    const error = new RazorpayApiError(400, 'BAD_REQUEST_ERROR', 'secret body');

    expect(redactProviderError(error)).toEqual({
      name: error.name,
      statusCode: 400,
      code: 'BAD_REQUEST_ERROR',
    });
  });

  it('should reduce other errors to their name', () => {
    expect(redactProviderError(new TypeError('x'))).toEqual({ name: 'TypeError' });
    expect(redactProviderError('x')).toEqual({ name: 'UnknownError' });
  });
});
