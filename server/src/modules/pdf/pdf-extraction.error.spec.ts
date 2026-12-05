import { describe, expect, it } from 'vitest';
import { PdfExtractionError } from './pdf-extraction.error.js';

describe('PdfExtractionError', () => {
  it('should carry the failure code and message', () => {
    const error = new PdfExtractionError('no_text', 'PDF contains no extractable text');

    expect(error).toBeInstanceOf(Error);
    expect(error.failure).toBe('no_text');
    expect(error.message).toBe('PDF contains no extractable text');
  });
});
