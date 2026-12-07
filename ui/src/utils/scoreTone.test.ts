import { describe, expect, it } from 'vitest';

import { getScoreMark, getScoreToneClass } from './scoreTone';

describe('scoreTone', () => {
  it('maps scores to marks at the 7 and 5 boundaries', () => {
    expect(getScoreMark(10)).toBe('check');
    expect(getScoreMark(7)).toBe('check');
    expect(getScoreMark(6.9)).toBe('~');
    expect(getScoreMark(5)).toBe('~');
    expect(getScoreMark(4.9)).toBe('!');
  });

  it('maps scores to tone classes at the same boundaries', () => {
    expect(getScoreToneClass(7)).toContain('--green-bg');
    expect(getScoreToneClass(5)).toContain('--accent-bg');
    expect(getScoreToneClass(0)).toContain('--red-bg');
  });
});
