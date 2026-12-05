import { applyDecorators } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';

const DEFAULT_MAX_IDEMPOTENCY_KEY_LENGTH = 128;

interface IApiIdempotencyKeyOptions {
  required?: boolean;
  maxLength?: number;
}

export const ApiIdempotencyKey = ({
  required = true,
  maxLength = DEFAULT_MAX_IDEMPOTENCY_KEY_LENGTH,
}: IApiIdempotencyKeyOptions = {}) =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required,
      description: 'Client-generated key that makes retries of this request safe',
      schema: { type: 'string', minLength: 1, maxLength },
    })
  );
