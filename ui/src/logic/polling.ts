const FAST_INTERVAL_MS = 1_500;
const MAX_INTERVAL_MS = 10_000;
// Most work finishes within these; after them the interval grows.
const FAST_POLLS = 10;
const BACKOFF_PER_POLL_MS = 500;
// About half an hour. A reload or a return to the screen asks again.
export const MAX_POLLS = 200;

interface IPolledQuery {
  state: { dataUpdateCount: number; errorUpdateCount: number };
}

/** The wait before asking again about pending work, or false to stop. */
export const pollInterval = (query: IPolledQuery, isPending: boolean): number | false => {
  const polls = query.state.dataUpdateCount + query.state.errorUpdateCount;
  if (!isPending || polls >= MAX_POLLS) return false;
  return Math.min(
    MAX_INTERVAL_MS,
    FAST_INTERVAL_MS + Math.max(0, polls - FAST_POLLS) * BACKOFF_PER_POLL_MS
  );
};
