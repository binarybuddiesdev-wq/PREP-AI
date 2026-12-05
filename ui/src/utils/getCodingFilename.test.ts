import { describe, expect, it } from 'vitest';

import { getCodingFilename } from './getCodingFilename';

describe('getCodingFilename', () => {
  it('camel-cases the title and appends the extension', () => {
    expect(getCodingFilename('Two Sum', 'ts')).toBe('twoSum.ts');
  });

  it('drops punctuation and extra whitespace', () => {
    expect(getCodingFilename('  Longest  Substring: (No Repeats)! ', 'py')).toBe(
      'longestSubstringNoRepeats.py'
    );
  });
});
