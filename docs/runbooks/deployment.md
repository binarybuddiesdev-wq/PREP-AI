# Deployment runbook

Images are built by [`cd.yml`](../../.github/workflows/cd.yml) and pushed to
`ghcr.io/<owner>/<repo>-server` and `-ui`, tagged `sha-<full commit SHA>`
([ADR-0015](../adr/0015-container-images-and-cd.md)). The workflow never
deploys; a person promotes an image. Provider-specific commands (where the
containers run) are added once a host is chosen.

## Processes

| Process | Image  | Command                       | Port | Health                 |
| ------- | ------ | ----------------------------- | ---- | ---------------------- |
| API     | server | `node dist/main.js` (default) | 3000 | `/healthz`, `/readyz`  |
| Worker  | server | `node dist/worker.main.js`    | none | queue and Redis gauges |
| Web     | ui     | nginx (default)               | 8080 | `/nginx-health`        |

Set `JOBS_WORKER_ENABLED=false` on the API when a separate worker runs.
Production requires `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET` and
`CORS_ORIGIN`; set `TRUST_PROXY_HOPS` to the number of proxies in front.
Keep `PISTON_EXECUTION_ENABLED=false` until the Piston isolation gate in
[TODO.md](../architecture/TODO.md) is signed off.

## Release steps

1. Confirm `main` CI and `cd` are green and note the commit SHA.
2. Take and verify a database backup (see [disaster recovery](disaster-recovery.md)).
3. Apply schema changes with a migration-capable account, in this order:
   MongoDB `pnpm prisma:push:mongodb` (additive only; run any backfill with
   writes paused), PostgreSQL schema, then the RLS SQL per the
   [RLS rollout guide](../backend/postgresql-rls-rollout.md). Runtime
   credentials must not be the schema owner.
   The SQL files are safe to repeat: re-run `server/prisma/rls/*.sql` and
   `server/prisma/audit/001-audit-log-controls.sql` on an existing database
   every release. A new audit action or worker policy that was not applied makes
   refunds fail and retry. Once, after the release that introduces it, run
   `pnpm prisma:notifications:backfill-owners` in `server/`.
4. Start the new worker image, then the new API image.
5. Wait for `/readyz` to pass, then run
   `k6 run -e BASE_URL=<env> load/smoke.js`.
6. Watch error rate, queue depth and provider failover for 15 minutes.

## Rollback

Redeploy the previous SHA for API, worker and web. Schema changes must be
backward compatible with the previous image (expand, deploy, then contract in a
later release); if one was not, restore from the backup taken in step 2 and
record the gap.
