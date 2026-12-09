# Load tests (k6)

Scripts that turn the targets in [`docs/architecture/nfrs.md`](../docs/architecture/nfrs.md)
into measurements. Install [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/); it is
not an npm dependency.

| Script        | Purpose                                                  | Run against       |
| ------------- | -------------------------------------------------------- | ----------------- |
| `smoke.js`    | Post-deploy check: `/healthz` and `/readyz` are fast     | any environment   |
| `api-read.js` | Read path under 20 concurrent users vs NFR §3 thresholds | staging, not prod |

```bash
k6 run -e BASE_URL=https://staging.example.com load/smoke.js
k6 run -e BASE_URL=https://staging.example.com -e AUTH_TOKEN=<jwt> load/api-read.js
```

Record each run's p50/p95/p99 in the PR or deployment record and update `nfrs.md`
from "target" to "measured" with the date and environment. A threshold failure makes
k6 exit non-zero, so these can gate a deploy later.

Do not point load scripts at production, and never commit a token. AI-backed routes
(theory evaluation, coding review, Study Chat) spend provider budget: test them with
the local test mode (ADR-0013) or a stubbed provider, not live keys.
