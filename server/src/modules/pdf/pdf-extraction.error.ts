export type TPdfExtractionFailure =
  'invalid_page_limit' | 'too_many_pages' | 'too_much_text' | 'no_text' | 'unparseable';

export class PdfExtractionError extends Error {
  constructor(
    readonly failure: TPdfExtractionFailure,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'PdfExtractionError';
  }
}
