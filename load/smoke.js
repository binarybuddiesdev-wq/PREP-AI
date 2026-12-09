// Quick post-deploy check: probes answer, quickly, under light concurrency.
//   k6 run -e BASE_URL=https://staging.example.com load/smoke.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL } from './lib.js';

export const options = {
  vus: 2,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<250'],
  },
};

export default function () {
  const live = http.get(`${BASE_URL}/healthz`);
  check(live, { 'healthz is 200': (r) => r.status === 200 });
  const ready = http.get(`${BASE_URL}/readyz`);
  check(ready, { 'readyz is 200': (r) => r.status === 200 });
  sleep(1);
}
