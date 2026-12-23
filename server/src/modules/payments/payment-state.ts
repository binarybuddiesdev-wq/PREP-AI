// How long a renewal may outlast its period while the provider cannot be asked about it.
export const RENEWAL_GRACE_MS = 24 * 60 * 60 * 1000;

const KNOWN_PROVIDER_STATUSES = new Set([
  'created',
  'authenticated',
  'active',
  'pending',
  'halted',
  'cancelled',
  'completed',
  'expired',
  'paused',
]);

export function normalizeProviderStatus(status: string): string {
  const normalized = status.toLowerCase();
  return KNOWN_PROVIDER_STATUSES.has(normalized) ? normalized : 'unknown';
}

export function hasPaidAccess(
  status: string,
  currentStart: Date | null,
  currentEnd: Date | null,
  now = new Date(),
  cancelAtPeriodEnd = false,
  providerUnreachable = false
): boolean {
  const normalizedStatus = normalizeProviderStatus(status);
  const graceMs =
    providerUnreachable && normalizedStatus === 'active' && !cancelAtPeriodEnd
      ? RENEWAL_GRACE_MS
      : 0;
  return (
    (normalizedStatus === 'active' || (normalizedStatus === 'cancelled' && cancelAtPeriodEnd)) &&
    currentStart !== null &&
    currentEnd !== null &&
    currentStart <= now &&
    currentEnd.getTime() + graceMs > now.getTime()
  );
}

export function resolveEntitledRole(currentRole: string, hasPaid: boolean): string {
  if (hasPaid) return currentRole === 'ADMIN' ? 'ADMIN' : 'PREMIUM';
  return currentRole === 'PREMIUM' ? 'USER' : currentRole;
}
