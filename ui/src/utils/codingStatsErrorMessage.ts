/** User-facing message for a failed coding-stats request, or null when it did not fail. */
export const codingStatsErrorMessage = (isError: boolean, error: unknown): string | null => {
  if (!isError) return null;
  const detail = error instanceof Error ? error.message.trim() : '';
  return detail
    ? `Coding stats could not be loaded: ${detail}`
    : 'Coding stats could not be loaded.';
};
