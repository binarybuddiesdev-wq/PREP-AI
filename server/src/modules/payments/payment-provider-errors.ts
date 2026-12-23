import { HttpException } from '@nestjs/common';

/**
 * True when the provider told us nothing about the resource: no response, throttled,
 * failing, or refusing our own credential. Any other 4xx is an answer about it.
 */
export const isProviderStateUnknown = (error: unknown): boolean => {
  const { statusCode } = (error ?? {}) as { statusCode?: unknown };
  return (
    typeof statusCode !== 'number' || [401, 403, 429].includes(statusCode) || statusCode >= 500
  );
};

/** The provider refused our own key, or billing is not configured: a person has to act. */
export const isProviderRefusingUs = (error: unknown): boolean => {
  if (error instanceof HttpException) return true;
  const { statusCode } = (error ?? {}) as { statusCode?: unknown };
  return statusCode === 401 || statusCode === 403;
};
