# 0011. Git workflow: branches, meaningful commits, rebase merges

- Status: Accepted (amended 2026-12-03)
- Date: 2026-12-03
- Deciders: owner, lead, repo and docs steward

## Context

The owner's rules: no single-line commits, only valuable commits with meaning, branches for
features and tasks off `main`, and one agent responsible for the repository. Several agents
work in parallel, so history must stay readable and `main` must stay deployable.

## Options considered

| Merge style | For | Against |
|---|---|---|
| Merge commits | Preserves exactly what happened. | Noisy, non-linear history; work-in-progress commits leak into `main`. |
| Squash merge | One commit per pull request, always clean. | Collapses several meaningful steps (for example "add adapter" and "add search") into one. |
| **Rebase merge of curated commits** | Linear history where every commit is a meaningful, reviewable step. | Requires tidying commits before merge. |

## Decision

- `main` is always deployable and is changed only through pull requests.
- Branches are named by intent: `feat/`, `fix/`, `chore/`, `docs/`, `refactor/`, `spike/`,
  followed by a short kebab-case description.
- Every commit has a subject in Conventional Commits form **and a body** explaining why the
  change exists and anything a reviewer should know. Work-in-progress commits are squashed
  into meaningful ones before merge.
- Pull requests are **rebase-merged** after the reviewer approves and the owner, or the lead
  for routine changes, signs off.
- The **repo and docs steward** agent owns branch hygiene, commit curation, pull requests,
  and release tags. Details: [git workflow](../process/git-workflow.md).

## Consequences

- `git log` on `main` reads as a changelog of meaningful steps.
- Agents must not push to `main` directly; the steward checks this.

## Amendment (2026-12-03): who merges

The first merge showed that the steward cannot act on owner approval: the owner speaks only
to the lead, an approval relayed by another agent carries no authority, and GitHub does not
let the owner approve pull requests opened from their own account. Therefore the **lead
merges**, after posting the approval record on the pull request. Who signs off what, which
reviewer verdicts allow a merge, and what the record contains are defined in the
[git workflow](../process/git-workflow.md#pull-requests).
The steward still owns branches, commits, pull requests, tags and the docs index.
