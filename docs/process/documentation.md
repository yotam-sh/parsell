# Documentation process

Last updated: 2026-12-03. Maintained by the repo and docs steward.

The owner's rule: comprehensive documentation and indexing. In practice that means every
document can be found from one place, and documents describe the system as it is.

## Rules

1. **One index.** Every document is linked from [docs/README.md](../README.md). A pull
   request that adds, renames or removes a document updates the index in the same pull request.
2. **Decisions go in ADRs** ([ADR 0001](../decisions/0001-record-architecture-decisions.md)),
   listed in the [decision log](../decisions/README.md). Accepted records are not rewritten.
   - When the **core choice changes** (another framework, architecture, data source strategy
     or product behavior), write a new record that supersedes the old one.
   - When the core choice **stands** and only a detail changes or a gap is filled (a field
     renamed, a type in a sketch refined, a library replaced by its own maintained
     successor, who performs a step), append a dated "Amendment" section to the record and
     show it in the decision log as "Accepted (amended YYYY-MM-DD)".
   - When unsure which applies, supersede. (Owner decision, 2026-12-03.)
3. **Docs change with the code.** A change to behavior, configuration, API or data model
   updates the affected documents in the same pull request. The reviewer checks this.
4. **Living documents carry a "Last updated" date** and an owner. Research documents are
   dated snapshots and are not updated; newer research gets a new file.
5. **Each top-level code directory has a README** (`backend/README.md`, `frontend/README.md`,
   `deploy/README.md`) covering purpose, layout, how to run, and how to test.
6. **Code documentation**: every public Python function, class and module has a docstring
   (Google style) stating purpose, arguments, return value and raised errors when not obvious.
   Exported TypeScript functions and components have TSDoc comments. Comments explain *why*.
7. **Configuration is documented where it is defined**: every setting in `.env.example` has a
   comment saying what it does, its default, and which ADR introduced it.

## Where things go

| Kind of content | Location |
|---|---|
| What the product is and why | `docs/product/` |
| Why a decision was made | `docs/decisions/` |
| How the market and its data work | `docs/domain/` |
| Dated investigations and vendor findings | `docs/research/` |
| How we work | `docs/process/`, `docs/team.md` |
| How to run, build and test a component | That component's `README.md` |
| Quick orientation for agents | `CLAUDE.md` |
