# ADR-0013: Add a guarded local test mode for practice and coding

## Status

Accepted

## Context

Developers need to repeat theory practice and coding flows with larger daily
limits and configurable practice session sizes. Changing a user's persisted
`ADMIN` role would also grant admin-only route access and make a local test
convenience an account authorization change.

## Decision

We will expose a separate request-scoped local test mode. The server enables it
only when `LOCAL_TEST_MODE_ENABLED=true` and `NODE_ENV=development`; the UI
chooses whether to request it with `X-PrepAI-Test-Mode: true`. `ClerkAuthGuard`
keeps the verified account role unchanged and derives a separate boolean for
the request. Only practice/coding quotas use configurable local test caps.
Admin-only routes, AI token budgets, code execution capacity, ownership checks,
and rate limits keep their existing behavior. The practice question ceiling is
configurable from 10 to 500.

## Consequences

- Developers can turn test limits on and off in Settings without changing a
  user's stored role or account permissions.
- The frontend keeps the preference in Redux and sends the header only through
  its shared API client.
- Local test mode is disabled by default, must not be enabled in production,
  and requires a backend restart after changing the server environment.
- The higher local daily caps and question ceiling still bound resource use;
  AI and execution safety caps are not bypassed.

## Alternatives considered

- **Set the user role to `ADMIN`:** rejected because it grants unrelated admin
  routes and persists beyond testing.
- **Trust a client-only toggle:** rejected because clients can be modified and
  server-side quotas would remain unchanged.

## References

- [ADR-0005: Redis quota counters](0005-redis-quota-counters.md)
- [Theory API specification](../routes/theory-api-spec.md)
- [Local development containers](../development-containers.md)
