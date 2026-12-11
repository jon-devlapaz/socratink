# Guard pack first run

Date: 2026-12-11 | Owner: Jon | Status: done, gate failed

## Question
Does main hold every guard in the guard pack on every run (pass^3), so the gate starts from a clean line?

## Change
None. This is the first run of the guard pack gate added in #465 (`--only guards`), on main as it is.

## Base and candidate
- Base: main 57539e5 (the guard pack merge).
- Candidate: the same ref. One side only, no compare.
- Commit at pre-registration: this file's commit.

## Base score now
Each guard held 10/10 on base in its own experiment (see LOG.md, Dec 10 and Dec 11). No guard pack run yet.

## Scenarios and runs
- Target: the guard pack, the 5 scenarios tagged `guard: true` in `evals/tutor/scenarios.ts`: knower-not-taught, dont-know-typed, partial-answer-not-finished, uses-learner-context, map-use-note. Always also: no new leaks, failed turns, or double questions.
- Runs: one dispatch, `--suite tutor --tutor sol --ref main --only guards --runs 3`: 15 conversations.

## Measures
- Check result: the "Gate the guard pack" step (`ci.ts guard results/candidate.json`). It passes only when every guard is clean on all 3 runs.
- Second measure: read the fail details in the log for any guard that fails.
- Which decides if they disagree: the gate step. A hand read can only explain a fail, not clear it.

## Keep rule
- Pass: every guard 3/3 clean. The gate is ready for merge batches.
- Fail: any guard below 3/3. No rerun: a rerun is a paid call. Open an issue with the guard, the run and the fail detail, and decide with Jon whether the fail is the tutor or the check.

## Spend cap
- Provider and model: OpenAI, gpt-6.2-sol (production tutor). Learner: scripted or the tutor model, as each scenario sets.
- Expected cost: about 30 to 50 Sol calls, about $1 (estimate from earlier runs, not measured).
- Hard stop at: one dispatch.

## Result
- Workflow run ids: 48893264902 (Sol, main 57539e5, one side, 3 runs a guard).
- Prompt hash: main 57539e5.
- Guards: gate failed, 3 of 5 clean on every run. partial-answer-not-finished 3/3, uses-learner-context 3/3, knower-not-taught 3/3, map-use-note 2/3, dont-know-typed 1/3. No failed turns, no internal notes, no double questions (35 turns).
- Fail details from the log: dont-know-typed runs 1 and 3 answered "I don't know" with a See it card in reply 2 and taught in reply 3 (32 and 43 words), one reply later than the check allows. map-use-note run 2 put "Explain your reasoning." after its question (ends-on-question).
- Transcripts read: not read. The results artifact host is blocked from the cloud session; the log shows only the fail details above.
- Decision and one-line reason: gate fails, no rerun by the keep rule. dont-know-typed held 10/10 on Dec 10, so 1/3 is a change or noise on a new main; Jon decides whether a See it card before teaching is right for "I don't know" (tutor fix) or not (check change).
