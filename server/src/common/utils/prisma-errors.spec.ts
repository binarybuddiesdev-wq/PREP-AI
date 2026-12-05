import { describe, expect, it } from 'vitest';
import { isUniqueViolation } from './prisma-errors.js';

describe('isUniqueViolation', () => {
  it('should return true for a P2002 error', () => {
    expect(isUniqueViolation({ code: 'P2002' })).toBe(true);
  });

  it('should return false for another Prisma error code', () => {
    expect(isUniqueViolation({ code: 'P2025' })).toBe(false);
  });

  it.each([null, undefined, 'P2002', 42, new Error('failed')])(
    'should return false for %s',
    (error) => {
      expect(isUniqueViolation(error)).toBe(false);
    }
  );
});
