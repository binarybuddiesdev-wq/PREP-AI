# ADR-0015: Ship the API, worker and web UI as container images built in CI

## Status

Accepted

## Context

The repository ran only from source: compose files mounted the working tree into
`node:22-alpine` and ran `pnpm install` at start. There was no artifact that
could be promoted from staging to production, so "deploy" had no definition. The
backend checklist in [TODO.md](../architecture/TODO.md) and the availability
targets in [nfrs.md](../architecture/nfrs.md) §2 both assume a repeatable
release. The API and the BullMQ worker are already separate entry points
(`dist/main.js`, `dist/worker.main.js`) and must scale independently
([ADR-0004](0004-bullmq-for-async-jobs.md)).

## Decision

- `server/Dockerfile` builds **one image** used for both processes. The default
  command runs the API; the worker overrides it with
  `node dist/worker.main.js`. One image means API and worker always run the same
  code and Prisma clients. It is multi-stage, runs as the non-root `node` user,
  carries production dependencies only, and has a `/healthz` health check.
- `ui/Dockerfile` builds the Vite bundle and serves it from unprivileged nginx
  with SPA fallback, immutable caching for hashed assets, and `no-cache` on
  `index.html`. Vite inlines `VITE_*` values at build time, so the API URL and
  the Clerk publishable key (both public) are build arguments. One image per
  environment follows from that.
- `.github/workflows/cd.yml` builds both images on pull requests that touch the
  Dockerfiles (no push) and builds and pushes them to GitHub Container
  Registry on `main` and `v*` tags, tagged by full commit SHA.
- The workflow **never deploys**. Promoting an image to an environment is a
  separate, human-approved step described in
  [the deployment runbook](../runbooks/deployment.md), because schema and RLS
  rollout is ordered and needs a backup first.
- Dependabot (npm per package, Actions, Docker) and CodeQL are added to meet the
  dependency-scanning and SAST rows of [nfrs.md](../architecture/nfrs.md) §7.
- Load tests live in `load/` as k6 scripts so the numbers in `nfrs.md` can be
  replaced by measurements.

## Consequences

- A release is an immutable image identified by commit SHA; rollback is
  redeploying the previous SHA (schema changes still follow the expand/contract
  rule in the runbook).
- The compose `full` profile is unchanged and stays the development path.
- Migrations are not run by the image. The pipeline must apply Mongo `db push`
  and the Postgres schema and RLS SQL in the documented order before the new
  image receives traffic. This is the main open gap: Postgres still uses
  `db push` rather than versioned migrations.
- Image scanning, signing and SBOMs are not added yet.
- The Piston runner is not containerised here; public code execution remains
  disabled ([ADR-0006](0006-defer-firecracker-isolation.md)).
