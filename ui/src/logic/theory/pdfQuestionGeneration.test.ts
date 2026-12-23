import { HTTPError } from 'ky';
import { describe, expect, it } from 'vitest';

import { isPdfQuestionGenerationPending } from './pdfQuestionGeneration';

const makeHttpError = (code?: string) => {
  const error = new HTTPError(
    new Response(null, { status: 409 }),
    new Request('http://localhost/api/v1/theory/session/session-one/questions'),
    {} as never
  );
  Object.assign(error, { data: { code } });
  return error;
};

describe('isPdfQuestionGenerationPending', () => {
  it('recognizes only the pending generation code', () => {
    expect(isPdfQuestionGenerationPending(makeHttpError('PDF_QUESTIONS_PENDING'))).toBe(true);
    expect(isPdfQuestionGenerationPending(makeHttpError('AI_TOKEN_BUDGET'))).toBe(false);
    expect(isPdfQuestionGenerationPending(makeHttpError())).toBe(false);
    expect(
      isPdfQuestionGenerationPending(new Error('PDF study questions are still being generated'))
    ).toBe(false);
  });
});
