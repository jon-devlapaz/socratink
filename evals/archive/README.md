# Archived evals

Tests for the tutor behaviour eval (`evals/tutor/cli.ts`, the `tutor` suite of `tutor-eval.yml`), archived on
2026-12-17 while the tutor is redesigned. `pnpm check` does not run them (`scripts/unlisted-tests.mjs` skips this
folder). The eval itself still runs through `pnpm eval:tutor:ci`. To bring a test back, move it to `evals/tutor/`.
Run one by hand: `node --test evals/archive/tutor/eval.test.ts`.
