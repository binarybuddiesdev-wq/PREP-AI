const UNIQUE_CONSTRAINT_VIOLATION_CODE = 'P2002';

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_CONSTRAINT_VIOLATION_CODE
  );
}
