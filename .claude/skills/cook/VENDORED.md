# Vendored: cook

This folder is a verbatim copy of [Leonxlnx/cook](https://github.com/Leonxlnx/cook), an agent
skill for visual-quality loops, used by Parsell's visual passes
([ADR 0010](../../../docs/decisions/0010-visual-quality-process.md)).

- Upstream commit: `b23cac6fd9439dfddcab61b14808e7bf72549b46` (copied 2026-12-04)
- License: MIT, Copyright (c) 2026 Leon Lin; see [LICENSE](LICENSE)
- Reviewed before vendoring: the markdown holds instructions only; `scripts/side-by-side.mjs`
  only runs `ffmpeg` to build comparison images.

Do not edit these files. To update, copy a newer upstream commit over them, review the diff,
and update the commit above. Parsell-specific choices (bar, time cap, references, banned
patterns) live in ADR 0010 and in each run's gitignored `cook/BRIEF.md`, never here.
