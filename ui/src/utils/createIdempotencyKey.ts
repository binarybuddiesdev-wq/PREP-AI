const BYTE_COUNT = 16;

export const createIdempotencyKey = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(BYTE_COUNT));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};
