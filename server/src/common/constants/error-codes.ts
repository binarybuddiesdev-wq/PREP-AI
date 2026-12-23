/**
 * Stable identifiers clients may branch on; message wording is free to change.
 * `ui/src/core/api/errorCodes.ts` must list the same values (see ADR-0016).
 */
export const ERROR_CODES = {
  DAILY_SESSION_LIMIT: 'DAILY_SESSION_LIMIT',
  DAILY_SOLVE_LIMIT: 'DAILY_SOLVE_LIMIT',
  DAILY_REVIEW_LIMIT: 'DAILY_REVIEW_LIMIT',
  AI_TOKEN_BUDGET: 'AI_TOKEN_BUDGET',
  PDF_QUESTIONS_PENDING: 'PDF_QUESTIONS_PENDING',
  BILLING_NOT_CONFIGURED: 'BILLING_NOT_CONFIGURED',
} as const;
