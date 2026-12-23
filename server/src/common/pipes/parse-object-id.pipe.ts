import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { INVALID_ID } from '@/common/constants/api.constants.js';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

/** A malformed MongoDB id is the caller's mistake, not a database failure. */
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
      throw new BadRequestException(INVALID_ID);
    }
    return value;
  }
}
