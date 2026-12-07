const HIGH_SCORE = 7;
const MID_SCORE = 5;

/** Badge colour classes for a 0-10 score: green from 7, amber from 5, red below. */
export const getScoreToneClass = (score: number): string => {
  if (score >= HIGH_SCORE) return 'bg-[var(--green-bg)] text-[var(--success-strong)]';
  if (score >= MID_SCORE) return 'bg-[var(--accent-bg)] text-[var(--accent-strong)]';
  return 'bg-[var(--red-bg)] text-[var(--danger-strong)]';
};

/** Marker for a 0-10 score: `check` from 7, `~` from 5, `!` below. */
export const getScoreMark = (score: number): 'check' | '~' | '!' => {
  if (score >= HIGH_SCORE) return 'check';
  if (score >= MID_SCORE) return '~';
  return '!';
};
