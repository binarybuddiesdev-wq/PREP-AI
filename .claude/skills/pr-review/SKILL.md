---
name: pr-review
description: Runs the stack architect-review skill (server-architect-review and/or ui-architect-review) on a GitHub pull request in an isolated worktree and posts each finding as an inline review comment via gh. Use when asked to review a PR number, a PR link, or "review this branch's PR."
---

# PR Review

Reviews a GitHub pull request with the stack architect-review skills (`server-architect-review` for `server/**`, `ui-architect-review` for `ui/**`, both when the PR touches both), then posts every finding as a review comment through the `gh` CLI.

Argument: the PR number or URL (`/pr-review 42`, `/pr-review https://github.com/<owner>/<repo>/pull/42`). With no argument, ask for one: the current branch is not necessarily the PR to review.

Requires an authenticated `gh` (`gh auth status`). If it is not, tell the user; do not work around it.

## Comment body contract

Every posted comment is **the defect in one to three plain sentences**, nothing else.

- **No** severity (`Blocker`, `Should-fix`, `Nit`), **no** owner (`architect`, `backend-developer`, `frontend-qa-engineer`, …), **no** "finding N of M", **no** headers.
- State the consequence when the defect does not make it obvious ("…so a second request in the same second double-charges the user").
- A short bullet list is fine when one finding covers several lines of one file; otherwise one comment per finding.

Severity and owner are triage for whoever commissioned the review, and stay in the local report. On a shared PR they read as presumptuous and leak internal process.

## Steps

### 1. Resolve the PR

```bash
gh pr view <pr> --json number,title,state,baseRefName,headRefName,headRefOid,url
```

- Note `baseRefName` (almost always `main`; PrepAI has no `dev` branch) and `headRefOid`, the exact commit under review. Step 5 compares against it.
- If `state` is `MERGED` or `CLOSED`, tell the user and ask before going on.

### 2. Check out the PR head in a worktree

```bash
git fetch origin pull/<pr>/head:pr-<pr>-review
git worktree add --detach <worktree-path> pr-<pr>-review
cd <worktree-path> && pnpm install
```

`<worktree-path>` is `/tmp/pr-<pr>-review`, or a short path such as `C:/wt-pr<pr>` on Windows (deep paths hit `MAX_PATH`). A worktree leaves the user's working directory and uncommitted work untouched, and reviews the PR's actual code. Install in `server/` and `ui/` too when the review needs them (each package has its own lockfile), and run `pnpm prisma:generate` in `server/` before a server gate.

### 3. Run the stack architect-review skills in the worktree

Pick the stack(s) from `gh pr diff <pr> --name-only`, then invoke `server-architect-review` and/or `ui-architect-review` from the worktree with the scope override `origin/<baseRefName>...HEAD`. This is an ordinary whole-branch scope; the trivial and mechanical-sweep exits still apply.

Every subagent those skills dispatch (the stack architect, the stack QA engineer, the default correctness pass) is told the worktree's absolute path as the repo root and prefixes every command with `cd <worktree-path> &&`. Otherwise it starts in the orchestrator's directory and reviews the wrong tree.

Those skills stay read-only. Fix nothing in the worktree: this skill posts findings, it does not resolve them.

### 4. Normalise findings into `findings.json`

Write one entry per finding from the merged report (including mandatory-walk `❌` rows and the file-shape section) to the scratchpad:

```json
[
  {
    "path": "server/src/modules/topic/topic.service.ts",
    "line": 42,
    "body": "Defect in one to three plain sentences."
  },
  {
    "path": "docs/architecture/architecture.md",
    "body": "A finding about a whole file, no specific line."
  },
  { "body": "A finding about the whole PR, e.g. no test file was added for new branching logic." }
]
```

- `path` is repo-relative with forward slashes; `line` is on the PR's **head** (new) side.
- Anchor each finding at its most specific site. A multi-file finding is posted once, at the primary site, naming the others in the body.
- `✅` and `➖` walk rows are not findings.
- No findings: an empty array. Tell the user, post nothing, go to step 7.

### 5. Preview, then ask

```bash
gh pr diff <pr> --name-only                                # sanity-check the findings.json paths
gh api repos/{owner}/{repo}/pulls/<pr> --jq '.head.sha'    # compare with step 1's headRefOid
```

If the head SHA moved (the author pushed), **go back to step 1**; the anchored lines may have moved.

Show the user every comment body with its `path:line` and ask through `AskUserQuestion` whether to post. **Nothing is posted without an explicit yes.**

### 6. Post

Inline, for a finding with a `line`:

```bash
gh api repos/{owner}/{repo}/pulls/<pr>/comments \
  -f body="<comment body>" \
  -f commit_id="<headRefOid>" \
  -f path="<path>" \
  -F line=<line>
```

General, for a finding without a `line` (prefix the path when there is one):

```bash
gh pr comment <pr> --body "\`<path>\`: <comment body>"
```

If GitHub rejects an inline anchor (422: the line is outside the diff hunk), post it as a general comment and tell the user. If a run fails partway, check `gh pr view <pr> --json comments` and retry only the comments that did not post.

Reply to the user with:

- the comment URLs GitHub returns;
- the counts of inline and general comments;
- the **full local architect-review report(s)**, severity and owner included; that triage lives here, never on the PR.

### 7. Clean up

```bash
git worktree remove <worktree-path>
git branch -D pr-<pr>-review
```

On **every** exit path: nothing to post, the user declined, or a step failed.

## Rules

- **Never post without the user's explicit yes** (step 5).
- **The comment body contract is absolute.**
- **Confirm the head SHA has not moved** before posting.
- **Never resolve, edit or delete an existing review thread**; only add comments.
- **Read-only on the PR's code.** Never push to the PR branch.
