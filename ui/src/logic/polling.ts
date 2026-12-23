const FAST_INTERVAL_MS = 1_500;
const MAX_INTERVAL_MS = 10_000;
// Most work finishes within these; after them the interval grows.
const FAST_POLLS = 10;
const BACKOFF_PER_POLL_MS = 500;
// About half an hour for one wait. A reload asks again.
export const MAX_POLLS = 200;

interface IPolledQuery {
  state: { dataUpdateCount: number; errorUpdateCount: number };
}

// The update counters last as long as the cached query, so each wait remembers where it began.
const waits = new WeakMap<IPolledQuery, { startedAt: number; key: string }>();

/**
 * The wait before asking again about pending work, or false to stop. `waitKey` names what
 * is being waited for; when it changes, polling starts quickly again.
 */
export const pollInterval = (
  query: IPolledQuery,
  isPending: boolean,
  waitKey = ''
): number | false => {
  if (!isPending) {
    waits.delete(query);
    return false;
  }

  const updates = query.state.dataUpdateCount + query.state.errorUpdateCount;
  let wait = waits.get(query);
  if (!wait || wait.key !== waitKey) {
    wait = { startedAt: updates, key: waitKey };
    waits.set(query, wait);
  }

  const polls = updates - wait.startedAt;
  if (polls >= MAX_POLLS) return false;
  return Math.min(
    MAX_INTERVAL_MS,
    FAST_INTERVAL_MS + Math.max(0, polls - FAST_POLLS) * BACKOFF_PER_POLL_MS
  );
};
