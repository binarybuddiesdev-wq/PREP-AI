const UNKNOWN_ERROR_NAME = 'UnknownError';

export function getErrorName(error: unknown): string {
  return error instanceof Error ? error.name : UNKNOWN_ERROR_NAME;
}
