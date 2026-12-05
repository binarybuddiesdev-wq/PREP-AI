---
name: git-commit
description: Use before any git commit in PrepAI, and only when the user asked for one. Writes a Conventional Commits message with a registered scope that passes commitlint.config.js and the husky commit-msg and pre-commit hooks.
---

# Git Commit (PrepAI)

Every commit follows **Conventional Commits**. `.husky/commit-msg` runs commitlint against `commitlint.config.js`, so an invalid message fails the commit.

## Format

```
<type>(<scope>): <summary>

<body>
```

### Type (required)

The `@commitlint/config-conventional` types:

| Type       | For                                        |
| ---------- | ------------------------------------------ |
| `feat`     | a new feature                              |
| `fix`      | a bug fix                                  |
| `docs`     | documentation only                         |
| `style`    | formatting only, no logic change           |
| `refactor` | restructuring that neither fixes nor adds  |
| `perf`     | a performance improvement                  |
| `test`     | adding or updating tests                   |
| `build`    | the build system or external build tooling |
| `ci`       | CI configuration (`.github/workflows/`)    |
| `chore`    | maintenance: dependency updates, tooling   |
| `revert`   | reverting an earlier commit                |

### Scope (optional, but an off-list scope fails)

`scope-enum` and `scope-case: lower-case` are enforced. Use one of:

```
server   ui   e2e   root   deps   config   docs   skills   agents   arch
```

| Scope    | Covers                                                                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `server` | `server/src/**`, `server/prisma/**`, `server/package.json`, `server/vitest.config.ts`                                                        |
| `ui`     | `ui/src/**`, `ui/package.json`, `ui/eslint.config.js`, `ui/vite.config.ts`, `ui/vitest.config.ts`, `ui/components.json`                      |
| `e2e`    | Root Playwright tests: `e2e/`, `playwright.config.ts`                                                                                        |
| `root`   | Top-level files: `package.json`, `tsconfig.json`, `.gitignore`, `.gitattributes`, `pnpm-lock.yaml`, `.github/`, README, CLAUDE.md, GEMINI.md |
| `deps`   | Dependency bumps in any `package.json`, with no other code change                                                                            |
| `config` | Tooling config: `eslint.config.js`, `prettier.config.js`, `commitlint.config.js`, `.husky/*`, `.nvmrc`, `.vscode/*`                          |
| `docs`   | `docs/**`                                                                                                                                    |
| `skills` | `.claude/skills/**`, `server/.claude/skills/**`, `ui/.claude/skills/**`                                                                      |
| `agents` | `.claude/agents/**`                                                                                                                          |
| `arch`   | Cross-cutting architecture work across `docs/architecture/**` and `docs/adr/**`                                                              |

Scopes that fail: `frontend`, `backend`, `api` (use `ui` / `server`); `eslint`, `commitlint`, `tooling`, `claude` (use `config`); `architecture` (use `arch`). If nothing fits, omit the scope (`docs: …`). Adding a scope to the enum is a deliberate config change, never a mid-commit fix.

### Summary (required)

- Imperative mood: "add", not "added" or "adds".
- Lowercase first letter, no trailing period, the whole header at most 72 characters. commitlint enforces these three (`subject-case`, `subject-full-stop`, `header-max-length`); the imperative mood is on you.

### Body (required for multi-file or non-trivial changes)

- A blank line after the summary; lines wrapped at 72 characters.
- Explain **what** changed and **why**, not how.
- Cite the ADR (`ADR-0009`), skill or doc (`docs/architecture/frontend-refactor.md`) the change follows, when relevant.

## Process

1. Read `git diff --staged`.
2. Pick the type and scope from the tables.
3. Commit. A subject-only message may use `git commit -m "<message>"`. A message with a body goes through a quoted heredoc, because backticks, quotes, `$` and `!` are mangled inside `-m`:

   ```bash
   git commit -F- <<'EOF'
   fix(server): handle expired refresh token gracefully

   Body line one.
   Body line two.
   EOF
   ```

   The quotes around `'EOF'` disable interpolation; keep them.

4. The hooks run:
   - **`pre-commit`** runs `lint-staged` (`eslint --fix` and `prettier --write` on staged files, re-staging their fixes) and then `node scripts/check-agent-docs.js`. It fails on an ESLint error that `--fix` cannot resolve, or on an instruction-file inconsistency.
   - **`commit-msg`** runs commitlint.

   If a hook fails, fix the code or the message and commit again. **Never `--no-verify`**; if a hook fails for the wrong reason, fix the hook.

## Examples

```
fix(server): handle expired refresh token gracefully
```

```
feat(server): add pagination to /users endpoint

Return results in pages of 25 by default. Accepts `page` and
`per_page` query parameters. Includes an `X-Total-Count` header
for client-side page calculation.
```

```
fix(ui): enforce layer import boundaries in eslint config

Add no-restricted-imports rules per ADR-0009 so components/ no
longer imports from data/ or logic/, and utils/ and core/ import
from no higher layer. Lint now catches the cheap violations; the
rest still goes through ui-architect-review.
```

## Pitfalls

- **A scope is not a type.** `chore(config): …` passes; `config: …` and `config(eslint): …` fail.
- `feat(ui): add login.` (period), `feat(ui): Add login` (capital) and `feat(ui): added login` (past tense) are all wrong; `feat(ui): add login` is right.
