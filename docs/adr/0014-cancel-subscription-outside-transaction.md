# ADR-0014: Call Razorpay for a cancellation outside the database transaction

## Status

Accepted

## Context

`cancelCurrentSubscription` called Razorpay while holding the per-user advisory
lock inside a PostgreSQL transaction with a 45 second timeout. A slow provider
response kept a database connection and the user's lock for that whole time,
which could exhaust the connection pool under provider latency.

## Decision

Cancellation now runs in three steps:

1. A short locked transaction finds the current subscription and checks it can
   be cancelled (or returns the already scheduled cancellation).
2. The Razorpay cancel call runs with no transaction open. An ambiguous failure
   is still confirmed with a fetch, and the response identity and status are
   validated before anything is saved.
3. A second short locked transaction re-reads the subscription by `id` and
   `userId`, then records the cancellation and its audit event. If a concurrent
   request already recorded it, it returns that result without writing again.

`syncProviderState` (webhook and expiry reconciliation) keeps its provider read
inside the lock on purpose. That read is a snapshot of remote state, and holding
the lock keeps two syncs from applying an older snapshot after a newer one.

`PaymentsService` is split into `PaymentSubscriptionService`,
`PaymentRefundService`, `PaymentWebhookService`, `PaymentReconciliationService`,
`PaymentRetentionService` and `PaymentEntitlementService`. Controllers and the
worker inject the service they need.

## Consequences

- A slow Razorpay response no longer holds a connection or the user lock.
- Two simultaneous cancel requests can both call Razorpay. The second call fails
  or repeats, the fetch fallback confirms it, and the second write is skipped.
- If the process stops after Razorpay cancels but before step 3, local state
  shows no cancellation until the user retries. This window existed before.
- The non-atomic MongoDB role write in entitlement projection is unchanged and
  still needs its own decision.
