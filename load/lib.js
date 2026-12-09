/* global __ENV -- provided by the k6 runtime */
// Shared helpers for the k6 scripts in this folder.
// BASE_URL: API origin, no trailing slash (default http://127.0.0.1:3000)
// AUTH_TOKEN: optional Clerk session JWT for authenticated routes. Tokens are
//             short-lived (60s), so authenticated runs must be short or use a
//             test-mode instance; never commit a token.
export const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

export function authHeaders() {
  return __ENV.AUTH_TOKEN ? { headers: { Authorization: `Bearer ${__ENV.AUTH_TOKEN}` } } : {};
}
