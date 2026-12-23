import { PipeTransform, Injectable, BadRequestException } from '@nestjs/common';
import type { ZodSchema } from 'zod';

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodSchema) {}

  public transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: result.error.issues
          .map(({ path, message }) => `${path.join('.') || 'value'}: ${message}`)
          .join(', '),
        data: null,
        error: 'Validation failed',
        meta: {
          errors: result.error.format(),
        },
      });
    }
    return result.data;
  }
}
