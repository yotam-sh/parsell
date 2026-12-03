# Team

Last updated: 2026-12-03

Parsell is built by the owner and a small squad of Claude agents. The squad is deliberately
small: every role owns a clear part of the system, and no role reviews its own work.
Agent definitions live in [`.claude/agents/`](../.claude/agents/).

## Roster

| Role | Agent | Owns | Never does |
|---|---|---|---|
| Owner | (human) | Product direction, budget, taste, final approval of visuals and releases | |
| Lead | main Claude session | Architecture, ADRs, task breakdown, integration, backend outside market data, deployment | Merges its own work without review |
| Market-data engineer | [`market-data-engineer`](../.claude/agents/market-data-engineer.md) | `backend/src/parsell/market_data/`, session calendars, provider adapters, [market sessions doc](domain/market-sessions.md) | Lets vendor formats leak past an adapter |
| Frontend engineer | [`frontend-engineer`](../.claude/agents/frontend-engineer.md) | `frontend/`, treemap, add-stock search, animations, the cook loop | Calls a data vendor from the browser |
| Reviewer and QA | [`reviewer`](../.claude/agents/reviewer.md) | Code review, tests, performance budgets, security, accessibility | Reviews work it wrote; edits the code under review |
| Repo and docs steward | [`repo-steward`](../.claude/agents/repo-steward.md) | Branches, commit curation, pull requests, release tags, the [docs index](README.md) | Merges pull requests; pushes to `main` |

Critic agents for the cook loop ([ADR 0010](decisions/0010-visual-quality-process.md)) are
not squad members. They are spawned fresh for each round with no project context, so their
judgment is independent.

## How work flows

1. **Plan.** The lead turns a roadmap milestone into tasks. Each task brief states the goal,
   the ADRs to read, the files the agent may change, and the done condition.
2. **Build.** An engineer works on a branch named per the [git workflow](process/git-workflow.md),
   updating the docs its change affects.
3. **Review.** The reviewer checks correctness, tests, budgets, security, accessibility, and
   that the change follows the ADRs. Findings go back to the builder.
4. **Integrate.** The steward curates commits, opens the pull request with the template, and
   confirms the docs index is complete.
5. **Approve and merge.** The owner signs off on product-visible changes in the working
   session; the lead signs off on routine ones. The lead then posts a pull request comment
   recording who signed off, when, and any step that was waived, and rebase-merges.
   The lead merges, not the steward, because the owner's approvals reach the lead directly
   and GitHub does not let the owner approve pull requests opened from their own account.

## Review matrix

| Work by | Reviewed by |
|---|---|
| Market-data engineer | Reviewer, then lead |
| Frontend engineer | Reviewer, then lead; visuals by cook critics and the owner |
| Lead | Reviewer, then owner |
| Steward (docs, workflow) | Lead |
