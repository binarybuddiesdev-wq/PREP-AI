import { describe, expect, it } from 'vitest';
import { MAX_POLLS, pollInterval } from './polling';

const queryWith = (dataUpdateCount = 0, errorUpdateCount = 0) => ({
  state: { dataUpdateCount, errorUpdateCount },
});

// Starts a wait, then reports the interval once `polls` more updates have arrived.
const intervalAfter = (polls: number, field: 'dataUpdateCount' | 'errorUpdateCount') => {
  const query = queryWith();
  pollInterval(query, true);
  query.state[field] = polls;
  return pollInterval(query, true);
};

describe('pollInterval', () => {
  it('should not poll when nothing is pending', () => {
    expect(pollInterval(queryWith(1), false)).toBe(false);
  });

  it('should start quickly and back off to ten seconds', () => {
    expect(intervalAfter(1, 'dataUpdateCount')).toBe(1_500);
    expect(intervalAfter(20, 'dataUpdateCount')).toBeGreaterThan(1_500);
    expect(intervalAfter(80, 'dataUpdateCount')).toBe(10_000);
  });

  it('should give up on work that never finishes', () => {
    expect(intervalAfter(MAX_POLLS, 'dataUpdateCount')).toBe(false);
    expect(intervalAfter(MAX_POLLS, 'errorUpdateCount')).toBe(false);
  });

  it('should poll new work quickly on a query that was updated many times before', () => {
    expect(pollInterval(queryWith(MAX_POLLS), true)).toBe(1_500);
  });

  it('should start again after the earlier work finished', () => {
    const query = queryWith();
    pollInterval(query, true);
    query.state.dataUpdateCount = MAX_POLLS;
    pollInterval(query, false);

    expect(pollInterval(query, true)).toBe(1_500);
  });

  it('should start again when different work becomes pending', () => {
    const query = queryWith();
    pollInterval(query, true, 'first.pdf');
    query.state.dataUpdateCount = MAX_POLLS;

    expect(pollInterval(query, true, 'first.pdf,second.pdf')).toBe(1_500);
  });
});
