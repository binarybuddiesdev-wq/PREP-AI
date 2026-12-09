// Read-path load against NFR section 3 (GET /topics: p95 < 250ms, p99 < 500ms).
//   k6 run -e BASE_URL=... -e AUTH_TOKEN=... load/api-read.js
//
// The API rate-limits general routes (100 req/min per key). Run this against a
// staging instance with a raised limit, or the 429s will dominate the result.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';
import { BASE_URL, authHeaders } from './lib.js';

const rateLimited = new Rate('rate_limited');

export const options = {
  stages: [
    { duration: '30s', target: 20 },
    { duration: '2m', target: 20 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:topics}': ['p(95)<250', 'p(99)<500'],
    rate_limited: ['rate<0.05'],
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/api/v1/topics`, {
    ...authHeaders(),
    tags: { endpoint: 'topics' },
  });
  rateLimited.add(res.status === 429);
  check(res, { 'topics is 200': (r) => r.status === 200 });
  sleep(0.5);
}
