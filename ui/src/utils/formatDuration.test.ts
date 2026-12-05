import { describe, expect, it } from 'vitest';

import { formatDuration } from './formatDuration';

const START = '2026-11-04T10:00:00Z';

describe('formatDuration', () => {
  it('returns null while the session is not completed', () => {
    expect(formatDuration(START, null)).toBeNull();
  });

  it('returns null for an invalid or negative range', () => {
    expect(formatDuration('nope', '2026-11-04T10:05:00Z')).toBeNull();
    expect(formatDuration(START, '2026-11-04T09:00:00Z')).toBeNull();
  });

  it.each([
    ['2026-11-04T10:00:30Z', '<1 min'],
    ['2026-11-04T10:07:00Z', '7 min'],
    ['2026-11-04T11:00:00Z', '1 hr'],
    ['2026-11-04T11:25:00Z', '1 hr 25 min'],
  ])('formats a session ending at %s as %s', (completedAt, expected) => {
    expect(formatDuration(START, completedAt)).toBe(expected);
  });
});
