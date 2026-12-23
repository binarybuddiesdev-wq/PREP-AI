import { HttpException } from '@nestjs/common';

/**
 * True when the provider gave no answer about the resource: no response, throttled or
 * failing. A 4xx is an answer, and our own HttpExceptions are configuration faults.
 */
export const isProviderStateUnknown = (error: unknown): boolean => {
  if (error instanceof HttpException) return false;
  const { statusCode } = (error ?? {}) as { statusCode?: unknown };
  return typeof statusCode !== 'number' || statusCode === 429 || statusCode >= 500;
};
