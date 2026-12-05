const MILLISECONDS_PER_DAY = 86_400_000;

export function getUtcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getSecondsUntilUtcMidnight(now = new Date()): number {
  const utcMidnight = Date.parse(`${getUtcDay(now)}T00:00:00.000Z`);
  return Math.max(1, Math.ceil((utcMidnight + MILLISECONDS_PER_DAY - now.getTime()) / 1000));
}
