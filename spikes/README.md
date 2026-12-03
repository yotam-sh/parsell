# Spikes

Time-boxed investigations that produce findings or an ADR (branch type `spike/`, see the
[git workflow](../docs/process/git-workflow.md)). Code here is kept so measurements can be
rerun; it is not imported by the application, and it is not held to the production test bar.
Findings live in `docs/research/`, decisions in `docs/decisions/`.

| Spike | Question | Findings | Decision |
|---|---|---|---|
| [2026-12-free-market-data](2026-12-free-market-data/README.md) | Which free source serves each market-data need, measured? | [Research](../docs/research/2026-12-free-source-evaluation.md) | [ADR 0012](../docs/decisions/0012-free-tier-source-matrix.md) (proposed) |
