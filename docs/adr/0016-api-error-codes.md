# ADR-0016: Stable error codes and 429 for usage limits

- Status: Accepted
- Date: 2026-12-23

## Context

The UI decided what to do by comparing the server's message text, so rewording a
message silently broke a screen. A daily limit was answered with 403, 409 or 429
depending on the module, and the UI showed every 403 as a missing permission.

## Decision

- The error envelope gains one optional field:
  `{ success, message, statusCode, path, timestamp, code? }`.
- `code` comes from `server/src/common/constants/error-codes.ts`, mirrored in
  `ui/src/core/api/errorCodes.ts`. A test fails when the two differ.
- Clients branch on `code` or status, never on `message`.
- Reaching a usage limit is 429 in every module.
- Any further change to the envelope needs its own ADR.

## Consequences

Adding the field is backward compatible. Moving limits from 403 and 409 to 429
is not: a client that matched those statuses must be updated in the same release.
