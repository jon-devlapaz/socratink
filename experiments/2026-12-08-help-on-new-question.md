# Grade help on the new question

Date: 2026-12-08 | Owner: Jon | Status: planned

## Question
Does the grader stop marking answers "with help" when the tutor's reply only confirmed the last answer, and still mark help after a correction?

## Change
Grader prompt only (`src/learning/skill-map-grader.ts`, `grade-2026-12-06` to `grade-2026-12-08`): judge the answer against the new question the reply asks; feedback that only confirms or restates what the learner got right is not help. A correction that explains the idea the new question asks about is still help (PEDAGOGY rules 5 and 6). Cause: the expert review of 2026-12-08 found 11 of 13 journal entries "With help." with one Hint press. The grader gets the tutor's whole reply, which opens with feedback on the previous answer.

## Base and candidate
- Base: the branch commit that adds only `evals/skill-map/gold/gold-feedback-01.json` and this file (old prompt, new gold items).
- Candidate: the next commit, the prompt change.
- Commit at pre-registration: the base commit above.

## Base score now
Unknown on the new file: no run yet. The base side of this run is the base score.

## Scenarios and runs
- Target: `gold-feedback-01`, 5 graded answers. Items 2 and 5 (confirming reply, then a new question, gold `aided: false`) and item 4 (correction, then a question on the same idea, gold `aided: true`).
- Guards: `gold-bread-01` and `gold-recursion-01`, every field.
- Runs: `pnpm eval:tutor:ci --suite skill-map-gold --ref <candidate> --compare <base>`, 3 repeats a side (the suite's fixed count), majority judgment. 276 grader calls a side at most.

## Measures
- Check result: per-item majority judgment against gold; the "help invented" and "hint not counted" buckets.
- Second measure: read the candidate's judgments on the 5 target items by hand.
- If they disagree, the hand read decides.

## Keep rule
- Keep if: on the target file the candidate has no "help invented" on items 2 and 5 and no "hint not counted" on item 4, and the base shows "help invented" on at least one of items 2 and 5 (proof the items catch the bug).
- Drop if: any guard item that the base judges right turns wrong on the candidate, in result, room or aided.
- If the base already judges items 2 and 5 right, the items do not reproduce the bug: do not keep on this run. Add a reply closer to Sol's real feedback and run again.
- Ties go to the base.

## Spend cap
- Provider and model: AI Gateway, the gold suite's default grader model.
- Expected cost: under $1 (at most 552 short grader calls).
- Hard stop at: one dispatch.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
