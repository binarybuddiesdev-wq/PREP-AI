# Theory API

All routes require a Clerk bearer token. User IDs are taken from the verified
session; clients must not send an owner ID.

## Read current theory usage and limits

`GET /api/v1/theory/stats`

Returns today's UTC practice-session usage and the role limits enforced when a
theory session starts. The `dailySessions.used` value is read from the same
Redis quota counter used by session creation. If the user record or Redis
counter is unavailable, the endpoint returns an error rather than fabricating
zero usage.

```json
{
  "success": true,
  "message": "Theory usage statistics fetched successfully",
  "data": {
    "dailySessions": { "used": 1, "limit": 3 },
    "questionsPerSession": 10,
    "localTestMode": {
      "available": false,
      "active": false,
      "maxQuestionsPerSession": 100
    }
  }
}
```

`dailySessions.limit` and `questionsPerSession` are derived from the
authenticated user's role and the server's `THEORY_*_FREE` or
`THEORY_*_PREMIUM` configuration. Redis errors return HTTP 503. A missing local
user returns HTTP 404.

For local development only, setting `LOCAL_TEST_MODE_ENABLED=true` makes
`localTestMode.available` true. Settings > Plan and billing then offers a
separate local test mode toggle. When enabled, the authenticated UI client
sends `X-PrepAI-Test-Mode: true`; the auth guard accepts it only when
`NODE_ENV=development` and the server feature flag is enabled. The response
reports the effective question/session limits. Test mode leaves the user's
saved role and admin-only routes unchanged. `LOCAL_TEST_MODE_MAX_QUESTIONS_PER_SESSION`
sets the question picker ceiling (10–500; default 100). Local daily practice
and coding test limits default to 1,000 and can be configured with
`LOCAL_TEST_MODE_DAILY_SESSIONS`, `LOCAL_TEST_MODE_DAILY_SOLVED`, and
`LOCAL_TEST_MODE_DAILY_REVIEWS`. AI token budgets and execution capacity limits
remain enforced.

See [the session idempotency contract](theory-session-idempotency.md) for
creating and retrying theory sessions.
