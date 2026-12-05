---
name: prisma-database
description: Use when writing or reviewing a Prisma query or model in the PrepAI server, choosing between the MongoDB and PostgreSQL clients, scoping data to the authenticated user (IDOR, withTenantContext), or debugging a missing generated client or an unavailable Postgres client. Triggers on work in server/prisma, server/src/prisma, or any Prisma call in a service. For changing an existing schema, index, backfill or seed, also use db-schema-change.
---

# Prisma & Database

Query-time rules for the two-database setup: which client, how to scope data, how to write queries. Changing a schema that already holds data is `db-schema-change`; a DTO, route spec or auth wiring is `api-design` / `nestjs-developer`.

## When to use

- Writing any `.find*`, `.create*`, `.update*`, `.delete*`, `.count` or `.aggregate` call in a service
- Adding a model or field (also read `db-schema-change`)
- Deciding which database a model belongs in
- Debugging a missing generated client or an unavailable Postgres client
- Running `prisma generate`, `db push` or `migrate`

## The two-database split

PrepAI runs **two Prisma clients** in one process (ADR-0001). Decide the database before you add a model; the schemas are `server/prisma/schema.prisma` (Mongo) and `server/prisma/schema.postgresql.prisma` (Postgres).

| Database                                   | Use it for                                                                                     | Models today (examples)                                                                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **MongoDB** (`PrismaService`)              | Content and profile data: users, settings, topics, questions, notifications, chat, PDF sources | `User`, `UserSettings`, `Topic`, `Question`, `InAppNotification`, `StudyChatConversation`, `PdfSource`, `IdempotencyOperation`            |
| **PostgreSQL** (`PrismaPostgresqlService`) | Transactional and relational data: sessions, answers, executions, payments, audit log, vectors | `TheorySession`, `TheoryAnswer`, `CodingSession`, `CodingQuestion`, `CodingAnswer`, `CodingExecution`, `PdfChunk`, `Payment*`, `AuditLog` |

Decision rule: document or profile-style read → Mongo. Joined and aggregated against sessions or answers → Postgres. AI/RAG vectors → Postgres (pgvector). Payments and audit log → Postgres. **No cross-database joins**: fetch each side separately and join in the service.

## The Postgres client and tenant context

`PrismaPostgresqlService.client_` is `undefined` when `POSTGRESQL_URL` is unset or the client was never generated. Every call site checks it and answers **503** (`ServiceUnavailableException` with a constant), never a 404: infrastructure unavailable is not "not found". Never remove that check.

User-owned Postgres data is read and written inside `withTenantContext(userId, …)`, which runs the operation in a transaction carrying the tenant identity for PostgreSQL row-level security (ADR-0012). The owner predicate stays in the `where` as well; RLS is defence in depth, not a replacement.

```ts
const pg = this.postgres.client_;
if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

const session = await this.postgres.withTenantContext(userId, (transaction) =>
  transaction.theorySession.findFirst({ where: { id: sessionId, userId } })
);
if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
```

## Non-negotiable rules

One line each; the full rule and examples are in [`references/rules.md`](references/rules.md).

1. **Never `new PrismaClient()`.** Inject `PrismaService` or `PrismaPostgresqlService`.
2. **Scope every user-owned query to the authenticated user.** The id comes from `request.user.id` (`@CurrentUser('id')`), never from `dto.userId` or a path value. Put it in the `where` so another user's row is simply not found (a 404; see `api-design` § contract). The full policy is `docs/architecture/data-isolation.md`.
3. **Soft-delete user-managed documents** with `isActive` or `deletedAt`, and filter on it. Hard delete is acceptable for sessions and answers.
4. **Index every column you filter or sort on**, in the same change that adds the query.
5. **`createdAt` on every model, `updatedAt` where rows change.**
6. **Mongo ids are `ObjectId`, Postgres ids are `uuid()`.** No `cuid()` or `nanoid()`.
7. **Foreign keys only within one database.** A cross-database link is a plain string looked up by hand.
8. **`Json` columns only for flexible, unqueried, per-user data.** Queryable fields get typed columns.
9. **Natural lookup keys are `@unique`** (`clerkUserId`, `email`, `slug`).

## Task → reference

| When you are…                                                                                        | Read                                                                           |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Running Prisma commands, or debugging a missing or unavailable client                                | [`references/setup.md`](references/setup.md)                                   |
| Unsure how a rule reads, or reviewing a query                                                        | [`references/rules.md`](references/rules.md)                                   |
| Writing a service method: reading, listing, creating, updating, deleting; avoiding N+1               | [`references/query-patterns.md`](references/query-patterns.md)                 |
| Adding a model, or proving users cannot read each other's data                                       | [`references/new-model-and-pitfalls.md`](references/new-model-and-pitfalls.md) |
| Changing a schema that already has data, adding an index to a populated table, a backfill, seed data | the `db-schema-change` skill                                                   |

## Common mistakes

| Mistake                                                       | Fix                                                                    |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `where: { userId: dto.userId }`                               | `where: { userId: request.user.id }`                                   |
| Fetch by id, then compare `session.userId` and return 403     | `findFirst({ where: { id, userId } })` and 404 on null                 |
| Using `client_` without checking it                           | Check it first; throw `ServiceUnavailableException` (503) when missing |
| `NotFoundException` when the Postgres client is missing       | `ServiceUnavailableException` with a constant                          |
| New filtered column, no `@@index`                             | Add the index with the query                                           |
| A loop that queries per item                                  | One query with `include`, or `where: { id: { in: ids } }`              |
| Reading both databases through one relation                   | Fetch separately, join in code                                         |
| "Cannot find module '…/generated/postgresql-client/index.js'" | `pnpm prisma:generate` in `server/`                                    |

## When in doubt

Mirror the existing models in both schema files, the query patterns in `server/src/modules/topic/topic.service.ts` (Mongo) and `server/src/modules/theory/theory.service.ts` (Postgres), and the service setup in `server/src/prisma/prisma.service.ts`. Where existing code contradicts a rule here, the rule wins for new code and the existing file is backlog.
