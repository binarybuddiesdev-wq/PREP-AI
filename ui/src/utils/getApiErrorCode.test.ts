import { describe, expect, it } from 'vitest';
import { getApiErrorCode } from './getApiErrorCode';

describe('getApiErrorCode', () => {
  it('returns the code of the response body', () => {
    expect(getApiErrorCode({ data: { code: 'DAILY_SESSION_LIMIT' } })).toBe('DAILY_SESSION_LIMIT');
  });

  it.each([undefined, 'text', new Error('boom'), { data: null }, { data: { code: 7 } }])(
    'returns nothing for %o',
    (error) => {
      expect(getApiErrorCode(error)).toBeUndefined();
    }
  );
});
