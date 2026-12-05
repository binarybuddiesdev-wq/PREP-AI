---
name: ui-architect-review
description: Reviews a PrepAI change under ui/ against the frontend conventions by running the ui Mechanical Gate, a mandatory cheap walk, the frontend-architect and frontend-qa-engineer judgment gates, and an unconditional default correctness pass. Use before merging a ui branch or when asked to review frontend changes. Read-only.
---

# Architect Review (ui)

A read-only review of a change under `ui/` against `ui-developer`, `react-developer`, `frontend-data-fetching`, `frontend-testing` and the implemented layers of ADR-0009 ([`docs/architecture/frontend-refactor.md`](../../../../docs/architecture/frontend-refactor.md)). The backend has its own `server-architect-review`; a change touching both packages runs both and presents the two reports together.

**This skill is read-only.** It reviews and reports. It never edits a repo file, never fixes what it finds and never runs the fix-and-re-review loop, so it is safe to run on any branch at any time, including someone else's.

## When to use

- Before merging a branch that touches `ui/` to `main`
- Before committing a frontend refactor (catches layer violations early)
- Whenever you want a second pair of eyes on a frontend change

## Review scope

Default: **the current branch versus `main`** (PrepAI has no `dev` branch).

```bash
git diff --name-only main...HEAD -- ui
git diff --stat main...HEAD -- ui
git log --oneline main..HEAD
```

The three-dot `main...HEAD` diffs against the merge base, so the review sees what the branch _adds_; two dots only for `git log`.

- **On `main`, or zero commits ahead:** review uncommitted work with `git diff HEAD -- ui` plus `git status --porcelain`, and say you took this fallback.
- **An argument overrides the default:** a path (`ui/src/pages`), a ref, a range, or `--staged`. State the resolved scope first.

## Process

### 1. Resolve scope

Run the commands above and keep the raw output. Note anything outside `ui/` (root config, docs) and hand it to the right reviewer.

### 2. Run the Mechanical Gate

Invoke `ui-verify-implementation`: Tier 1 always, Tier 2 by its table. Every later step reads this output instead of re-running the suite.

### 3. Run the mandatory walk (always)

Cheap, objective and answerable from the diff alone, so it runs even on a one-line change. **You run it yourself, never a subagent.** Emit a visible `Check | Result | Note` block, one row per item, before any finding:

| Check                                                                                                                                 | Result                            |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Naming — does a new identifier fail `ui-developer` § Naming?                                                                          | ✅ / ❌ (`file:line`)             |
| Comments — does a new comment restate _what_ instead of _why_?                                                                        | ✅ / ❌                           |
| Props interface — does a new component inline its props type, or name it without the `I` prefix (`IHelloProps` in `Hello.types.ts`)?  | ✅ / ❌ / ➖ (no component added) |
| New component shape — named export, arrow function, one component per file, `PascalCase.tsx`?                                         | ✅ / ❌ / ➖                      |
| API access — does the diff call `fetch` or `ky` directly instead of `useApiClient()`?                                                 | ✅ / ❌ / ➖                      |
| Failures reported, not swallowed — does a new or changed `catch` / `.catch(` do nothing, only `console`, or leave a loading flag set? | ✅ / ❌ / ➖ (no catch touched)   |
| Memoization — is a new `memo()` paired with reference-stable props at its callers?                                                    | ✅ / ❌ / ➖                      |

`✅` checked, nothing found. `❌` a finding, which also goes in the ranked list with its full entry. `➖` does not apply, with the reason. Never silently omit a row.

### 4. Classify the change

**File count is not a risk signal; design novelty is.**

- **Trivial:** single file; no new or changed exported component, hook, type or prop; no new route or state slice; no new pattern. Renames, typo fixes, a single-conditional fix, a class tweak. (Root `CLAUDE.md` treats any `ui/` change beyond a one-line fix as non-trivial for dispatch.)
- **Mechanical sweep:** the same known-correct edit repeated, introducing no new interface, pattern or behaviour. The test: _is correctness decided by mechanical ground truth?_ If "lint is silent, it builds, tests pass" fully establishes it, there is nothing to judge.
- **Non-trivial:** adds or changes an exported component, hook or type; a route; a Redux slice; `service/api/` or a query key; Clerk gating; introduces a pattern new to that area; changes behaviour, error handling or the backend contract it depends on; any new feature work.

A trivial change or sweep still gets the mandatory walk and the default correctness pass; only the judgment gates are skipped. Say so, report the gate and walk results, and offer a forced judgment pass rather than manufacturing one. A sweep that turns up a real defect: split that fix out and treat it as non-trivial.

### 5. Dispatch the judgment gates (non-trivial only)

Dispatch `frontend-architect` with the checklist in [`references/checklist.md`](references/checklist.md) and the contract in [`references/dispatch-prompt.md`](references/dispatch-prompt.md). If the change has thin test coverage or an impact footprint wider than the diff (other importers of a changed component, shared query keys, a changed prop shape), dispatch `frontend-qa-engineer` in the **same message**. Both read the gate output, so serialising them only adds latency.

### 6. Dispatch the default correctness pass (always)

In the same message as step 5, dispatch one `general-purpose` subagent for **general correctness and simplification**: bugs, edge cases and needless complexity that need no architectural judgement. It runs on every review, trivial or not; it neither depends on nor substitutes for the other gates. Give it the same context, name `frontend-architect`'s and `frontend-qa-engineer`'s territory as already covered so it does not restate their findings, and tell it never to dispatch further subagents.

### 7. Merge the report

Merge every gate's findings and the walk block into one report in the format of [`references/report-format.md`](references/report-format.md). Never relay separate reports.

## Rules (non-negotiable)

- **Read-only, always.** Findings route to a named owner; the user decides what to fix and when.
- **Never run the fix-and-re-review loop from here.**
- **Evidence, not assertions.** Paste real gate output; never call a gate green without it. For a visible change, say whether the screen was actually run.
- **Flag confirmed violations that the diff adds.** The layers are implemented, so apply every layer check against the import rules in `docs/architecture/frontend-refactor.md` and [`references/checklist.md`](references/checklist.md). The old backlog (default-exported pages, `fetch` in `SettingsPage`, an empty store) is resolved and exempts nothing.
- **Dispatch prompts are self-contained.** Assume the subagent knows nothing of this conversation; carry the review-only line verbatim.
- **All subagents go in one message.**
- **The default correctness pass is never skipped.**
- **State the fallback you took, and show your exemptions** in the report instead of silently omitting a finding.

## References

- [`references/checklist.md`](references/checklist.md): what to flag
- [`references/dispatch-prompt.md`](references/dispatch-prompt.md): the dispatch contract
- [`references/report-format.md`](references/report-format.md): the report and file-shape section
- Sibling skills: `ui-developer`, `react-developer`, `frontend-data-fetching`, `frontend-testing`, `ui-verify-implementation`
