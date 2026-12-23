import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ParseObjectIdPipe } from './parse-object-id.pipe.js';

describe('ParseObjectIdPipe', () => {
  const pipe = new ParseObjectIdPipe();

  it('should pass a MongoDB id through', () => {
    expect(pipe.transform('507f1f77bcf86cd799439011')).toBe('507f1f77bcf86cd799439011');
  });

  it.each(['abc', '', '507f1f77bcf86cd79943901z', undefined])('should reject %o', (value) => {
    expect(() => pipe.transform(value)).toThrow(BadRequestException);
  });
});
