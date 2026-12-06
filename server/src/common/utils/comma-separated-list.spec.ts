import { describe, expect, it } from 'vitest';
import { parseCommaSeparatedList } from './comma-separated-list.js';

describe('parseCommaSeparatedList', () => {
  it('trims entries and drops empty ones', () => {
    expect(parseCommaSeparatedList(' a , ,b,')).toEqual(['a', 'b']);
  });

  it.each([undefined, '', '  '])('returns an empty list for %j', (rawList) => {
    expect(parseCommaSeparatedList(rawList)).toEqual([]);
  });
});
