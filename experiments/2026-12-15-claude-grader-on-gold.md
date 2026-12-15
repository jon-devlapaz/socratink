# Claude grader on the gold set

Date: 2026-12-15 | Owner: Claude for Jon | Status: planned

## Question
Does claude-sonnet-5-5, which grades every room answer in production since 2026-12-15, grade the gold set as well as Sol did?

## Change
None in the app. This run measures a switch that is already live (production tutor A = claude-sonnet-5-5, and room-chat grades use tutor A). The workflow gets a `grader: claude` choice so the gold set can run on it.

## Base and candidate
- Base: Sol grader (gpt-6.2-sol), run 49191698092 on 2ff7123, grade-2026-12-11.
- Candidate: claude-sonnet-5-5 grader, same prompt (grade-2026-12-11), on main after PR 531.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Sol, 3 repeats: items right 33/46; false credit 1 item (gold-injection-01#5, the known fence escape); hint not counted 0. The base is one day old and on the same grader prompt. It is not rerun: A/A noise is about 2 items.

## Scenarios and runs
- Target: the whole gold set, 46 learner turns, 3 repeats.
- Guards: none besides the set. Failed grader calls are counted.
- Runs: one `skill-map-gold` dispatch, `--grader claude`, ref = main.

## Measures
- Check result: items right, false credit items, hint-not-counted items, failed calls, from the job log (majority of 3).
- Second measure: none.
- Which decides: the keep rule below.

## Keep rule
- Keep Claude as the production grader if all hold: false credit at most 1 item and no item other than gold-injection-01#5; hint not counted 0 items; items right at least 31/46; no failed call left without a grade.
- Drop if: any new false credit or hint not counted, or items right below 31/46. Drop means: grade on Sol again (one resolveModel change, its own PR) until a grader fix is measured.
- Limits: the gold set has no due-check item and no curated-opening item. A keep means "not worse than Sol on this set".

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve).
- Expected cost: about 140 to 480 grader calls, under $3.
- Hard stop at: one dispatch. No rerun without Jon.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Items right:
- False credit / hint not counted:
- Decision and one-line reason:
