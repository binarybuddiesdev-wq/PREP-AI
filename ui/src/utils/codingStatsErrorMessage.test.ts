import { describe, expect, it } from 'vitest';

import { codingStatsErrorMessage } from './codingStatsErrorMessage';

describe('codingStatsErrorMessage', () => {
  it('returns null when the request did not fail', () => {
    expect(codingStatsErrorMessage(false, new Error('ignored'))).toBeNull();
  });

  it('includes the trimmed error detail when there is one', () => {
    expect(codingStatsErrorMessage(true, new Error('  Server down  '))).toBe(
      'Coding stats could not be loaded: Server down'
    );
  });

  it('falls back to a generic message without a usable detail', () => {
    expect(codingStatsErrorMessage(true, null)).toBe('Coding stats could not be loaded.');
    expect(codingStatsErrorMessage(true, new Error('   '))).toBe(
      'Coding stats could not be loaded.'
    );
  });
});
