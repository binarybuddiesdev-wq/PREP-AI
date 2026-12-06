import { describe, expect, it } from 'vitest';
import { hasExplicitCorsOrigins, parseCorsOrigins } from './cors-origins.js';

describe('CORS origin parsing', () => {
  it('splits, trims and drops empty entries', () => {
    expect(parseCorsOrigins(' https://a.test , ,https://b.test,')).toEqual([
      'https://a.test',
      'https://b.test',
    ]);
  });

  it('returns no origins when the value is missing', () => {
    expect(parseCorsOrigins(undefined)).toEqual([]);
  });

  it.each([
    ['https://a.test', true],
    ['https://a.test, https://b.test', true],
    ['*', false],
    ['https://a.test,*', false],
    ['  ', false],
    [undefined, false],
  ])('treats %j as explicit origins: %s', (rawOrigins, expected) => {
    expect(hasExplicitCorsOrigins(rawOrigins)).toBe(expected);
  });
});
