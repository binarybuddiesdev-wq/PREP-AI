import { ERROR_CODES } from '@/core';
import { getApiErrorCode } from '@/utils';

export const isPdfQuestionGenerationPending = (error: unknown): boolean =>
  getApiErrorCode(error) === ERROR_CODES.PDF_QUESTIONS_PENDING;
