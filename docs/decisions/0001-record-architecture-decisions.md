# 0001. Record decisions as ADRs

- Status: Accepted
- Date: 2026-12-03
- Deciders: owner, lead

## Context

The owner's first working rule is that every operation and decision has reasoning and logic
behind it. Parsell is built by a squad of agents that start each task with no memory of
earlier conversations. Reasoning that lives only in a chat is lost the moment the chat ends,
and an agent that cannot see why a choice was made will eventually undo it.

## Options considered

### Option A: Decisions in chat and commit messages only
Cheap. Commit bodies explain *changes*, but not the options that were rejected, and they
are hard to find by topic.

### Option B: One large design document
Easy to read once, hard to keep current; edits silently overwrite past reasoning.

### Option C: Architecture Decision Records
One short, numbered file per decision with context, options, decision and consequences.
Records are never rewritten in substance; a changed mind produces a new record that
supersedes the old one.

## Decision

Option C. Records live in `docs/decisions/`, are listed in the
[decision log](README.md), and use the [template](template.md). A decision needs a record
when it affects architecture, data sourcing, security, product behavior, or anything an
agent might reasonably be tempted to reverse.

## Consequences

- Agents read the relevant records before working in an area (CLAUDE.md requires it).
- A pull request that contradicts an accepted record must add a superseding record.
- Small overhead per decision, paid back the first time someone asks "why did we do this?".
