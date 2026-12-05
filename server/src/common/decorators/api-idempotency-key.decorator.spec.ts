import { describe, expect, it } from 'vitest';
import { ApiIdempotencyKey } from './api-idempotency-key.decorator.js';

const SWAGGER_PARAMETERS_METADATA_KEY = 'swagger/apiParameters';

const readHeaders = (target: object) =>
  Reflect.getMetadata(SWAGGER_PARAMETERS_METADATA_KEY, target) as Array<Record<string, unknown>>;

describe('ApiIdempotencyKey', () => {
  it('should document a required, bounded Idempotency-Key header by default', () => {
    class Controller {
      @ApiIdempotencyKey()
      handler() {}
    }

    expect(readHeaders(Controller.prototype.handler)).toEqual([
      expect.objectContaining({
        name: 'Idempotency-Key',
        in: 'header',
        required: true,
        schema: { type: 'string', minLength: 1, maxLength: 128 },
      }),
    ]);
  });

  it('should document an optional header when requested', () => {
    class Controller {
      @ApiIdempotencyKey({ required: false })
      handler() {}
    }

    expect(readHeaders(Controller.prototype.handler)[0]).toMatchObject({ required: false });
  });
});

describe('ApiIdempotencyKey maxLength', () => {
  it('should document a custom maximum length', () => {
    class Controller {
      @ApiIdempotencyKey({ maxLength: 200 })
      handler() {}
    }

    expect(readHeaders(Controller.prototype.handler)[0]).toMatchObject({
      schema: { type: 'string', minLength: 1, maxLength: 200 },
    });
  });
});
