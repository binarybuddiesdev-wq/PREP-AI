import { describe, expect, it } from 'vitest';
import { getSecondsUntilUtcMidnight, getUtcDay } from './utc-day.js';

describe('getUtcDay', () => {
  it('should return the UTC calendar day', () => {
    expect(getUtcDay(new Date('2026-12-05T23:59:59.999Z'))).toBe('2026-12-05');
  });

  it('should use UTC rather than the local time zone', () => {
    expect(getUtcDay(new Date('2026-12-05T00:00:00.000+05:30'))).toBe('2026-12-04');
  });
});

describe('getSecondsUntilUtcMidnight', () => {
  it('should return a full day at exactly UTC midnight', () => {
    expect(getSecondsUntilUtcMidnight(new Date('2026-12-05T00:00:00.000Z'))).toBe(86_400);
  });

  it('should round a partial second up', () => {
    expect(getSecondsUntilUtcMidnight(new Date('2026-12-05T23:59:58.500Z'))).toBe(2);
  });

  it('should never return less than one second', () => {
    expect(getSecondsUntilUtcMidnight(new Date('2026-12-05T23:59:59.999Z'))).toBe(1);
  });
});
