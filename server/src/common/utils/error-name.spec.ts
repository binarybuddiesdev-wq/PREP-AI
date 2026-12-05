import { describe, expect, it } from 'vitest';
import { getErrorName } from './error-name.js';

describe('getErrorName', () => {
  it('should return the name of an Error', () => {
    expect(getErrorName(new TypeError('bad'))).toBe('TypeError');
  });

  it.each(['text', 42, null, undefined, {}])('should return UnknownError for %s', (value) => {
    expect(getErrorName(value)).toBe('UnknownError');
  });
});
