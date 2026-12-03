# Git workflow

Last updated: 2026-12-03. Decision record: [ADR 0011](../decisions/0011-git-workflow.md).
Maintained by the repo and docs steward.

## Branches

- `main` is always deployable and changes only through pull requests.
- Branch from the latest `main`, named `<type>/<short-kebab-description>`:

| Type | Use for | Example |
|---|---|---|
| `feat/` | New user-visible capability | `feat/add-stock-search` |
| `fix/` | Bug fix | `fix/tase-agorot-conversion` |
| `refactor/` | Restructuring without behavior change | `refactor/quote-service-scheduler` |
| `docs/` | Documentation only | `docs/deployment-guide` |
| `chore/` | Tooling, configuration, dependencies | `chore/project-foundation` |
| `spike/` | Time-boxed investigation; produces findings or an ADR | `spike/free-market-data-sources` |

## Commits

Every commit is a meaningful, self-contained step and has a **subject and a body**.
Single-line commits are not allowed.

```text
feat(market-data): add TASE adapter with agorot-to-shekel normalization

TASE prices arrive in agorot from this provider, while the rest of the
system works in major currency units. Converting at the adapter boundary
keeps every downstream consumer currency-agnostic (see market-sessions.md).

The adapter declares DELAYED freshness with a 15-minute delay, so tiles
label TASE prices honestly until a real-time source is licensed.
```

- Subject: Conventional Commits form `type(scope): summary`, imperative mood, at most 72 characters.
- Body: why the change exists, what a reviewer should notice, trade-offs, links to ADRs or issues.
- Before review, squash work-in-progress commits ("wip", "fix typo") into the meaningful commit they belong to.
- Commits made with agent help end with the co-author trailer used in this repository.

## Pull requests

- Opened by the steward using the [pull request template](../../.github/pull_request_template.md).
- One purpose per pull request. A pull request that needs "and" in its title is usually two.
- Must state: why, what changed, documentation updated, how it was verified.
- Merged with **rebase merge**, by the lead, once both of these hold:
  1. **Reviewer verdict.** "Approve": ready. "Approve with minor fixes": ready once the
     fixes are made and the lead has verified them. "Changes required": the reviewer reviews
     again after the fixes.
  2. **Sign-off.** The **owner** signs off, in the working session, on anything a user would
     notice (UI, data shown, behavior) and on anything that changes how we work (process
     rules, the core choice of a decision record). The **lead** signs off routine internals
     (tooling, tests, refactors, docs that describe existing behavior). (Owner decision,
     2026-12-03.)
- **Approval record.** Before merging, the lead posts a pull request comment stating: the
  reviewer's verdict (and, for minor fixes, that they were verified), who signed off and
  when, and any step the owner waived. Every agent works through the owner's GitHub account,
  so GitHub's own review approvals are not available; this comment replaces them. Other
  documents refer to this definition rather than repeating it.

## Releases

- Tags follow semantic versioning: `vMAJOR.MINOR.PATCH`. A tag triggers the container image
  build ([ADR 0009](../decisions/0009-deployment-truenas-cloudflare.md)).

## Recommended repository settings (owner action)

- Protect `main`: require a pull request, disallow force pushes, allow rebase merge only.
