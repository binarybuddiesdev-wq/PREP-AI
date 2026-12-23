import { describe, expect, it } from 'vitest';
import { MAX_POLLS, pollInterval } from './polling';

const after = (dataUpdateCount: number, errorUpdateCount = 0) => ({
  state: { dataUpdateCount, errorUpdateCount },
});

describe('pollInterval', () => {
  it('should not poll when nothing is pending', () => {
    expect(pollInterval(after(1), false)).toBe(false);
  });

  it('should start quickly and back off to ten seconds', () => {
    expect(pollInterval(after(1), true)).toBe(1_500);
    expect(pollInterval(after(20), true)).toBeGreaterThan(1_500);
    expect(pollInterval(after(80), true)).toBe(10_000);
  });

  it('should give up on work that never finishes', () => {
    expect(pollInterval(after(MAX_POLLS), true)).toBe(false);
    expect(pollInterval(after(0, MAX_POLLS), true)).toBe(false);
  });
});
