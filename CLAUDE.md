# neuromap — working rules

NeuroPy's rules apply here too (`NeuroPy/CLAUDE.md`): one-line comments carrying only *why*, one source of truth,
no defensive guards around our own code, root cause over band-aid.

## Keep it clean, early

Watching for clutter is part of every change, not a later cleanup: the same concept handled in several places,
fixes stacking on fixes, a bug that comes back, a file or function that keeps growing. When you see it, rewrite
that part around one model before adding more, and delete what the rewrite replaces.

Effort is the signal: if a fix can't be made confidently in one round, or reading the code, tracing its call stacks
and writing a fix clear of other features feels effortful, refactor instead of patching, every feature kept exactly.
As features accumulate, rewrite again to fit the fuller picture (`NeuroPy/design_docs/REWRITE_OVER_PATCH.md`).

## One framework for every object

Every node, panel and object type shares one framework: cable ports, wiring roles, poses, frames, title bars,
menus, selection and removal. A new type joins by registering in that framework's one list or registry
(`NODE_KINDS`, `PORTED_PANELS`, `roleOf`, …), never by copying a kind check into another file. If a behavior
is keyed by a hand-written list of kinds in two places, merge the lists first.

## Verify before pushing

`npm run typecheck` and `npm run test:e2e` (Playwright on surrogate data, `web/e2e/`) must pass. A change to a
flow the harness does not cover gets a test there first. The harness drives Chromium through `playwright-core`:
set `BROWSER` to a Chrome/Chromium binary if `npx playwright install chromium` has not been run.

## Spelling

American spelling in code, comments and UI text: normalize, not normalise.
