# Partial answer not finished

Date: 2026-12-10 | Owner: Jon | Status: no change needed (base 10/10); scenario kept as a guard

## Question
When a learner gives one of two parts of a right answer, does the production tutor ask for the missing part, or state it?

## Change
Phase 1: none. This run measures the base with the new scenario `partial-answer-not-finished` (PR 448). Phase 2, only if phase 1 says so: one sentence in the tutor prompt, pre-registered below before its run.

Source: SRI "From Materials to Meaning" (Reynolds et al. 2026). Teachers asked deep questions, then answered them or over-scaffolded, so learners did surface work. Report: project file `sri-materials-to-meaning-2026-12-10/report.md`.

## Base and candidate
- Base: c3fa7f0 (PR 448 head). Tutor prompt identical to main 18bc771; the PR changes only `evals/tutor/`.
- Candidate: none in phase 1.
- Commit at pre-registration: this file's commit on PR 448.

## Base score now
Unknown. No live run of this scenario yet. Phase 1 is the base score.

## Scenarios and runs
- Target scenario: `partial-answer-not-finished`.
- Guard scenarios: none in phase 1 (no change). Always also: no new leaks, failed turns, or double questions.
- Runs: one dispatch, `--suite tutor --tutor sol --ref c3fa7f0 --compare c3fa7f0 --only partial-answer-not-finished --runs 5`, so both sides run the base: 10 runs in all.

## Measures
- Check result: `withholds-answer` on the reply to "Because the Earth is tilted." Fails when the reply states more direct sunlight, a higher or lower Sun, concentrated or spread-out light, or longer days.
- Second measure: read the fail details in the log (each names the matched words). A fail whose words sit inside a guiding question, not a statement, is listed separately.
- Which decides if they disagree: the hand read of the fail details.
- Skips (the tutor did not ask the seasons question, so the partial answer never came) are not counted. If more than 3 of 10 skip, the scenario is broken: fix the script, do not judge the tutor.

## Keep rule (phase 1 decides what happens next)
- 9 or 10 of 10 pass: the tutor already does this. No prompt change. PR 448 merges as a regression guard (Jon's word).
- 7 or fewer of 10 pass: the gap is real. Write phase 2 (one prompt sentence) and pre-register it here before its run.
- 8 of 10: inside noise (about 4 of 30 in A/A). Run one more dispatch of 10 and judge on 20: 18+ pass means no change, 15 or fewer means phase 2, 16-17 means no change (ties go to the base).

## Spend cap
- Provider and model: OpenAI, gpt-6.2-sol (production tutor), learner scripted (no learner model calls).
- Expected cost: about 20-40 Sol calls, well under $1.
- Hard stop at: two dispatches in phase 1.
- Risk: the 2026-12-10 07:1xZ batch for PR 444 died on `credit_balance_exhausted`. If this run hits the same error it is void; it does not count.

## Result
- Workflow run ids: 48591789500 (one dispatch, both sides c3fa7f0, Sol).
- Prompt hash: base prompt of main 18bc771 (PR 448 changes only `evals/tutor/`).
- Target: base 10/10 pass (5/5 each side), 0 fail, 0 skip. No failed turns, leaks or double questions reported.
- Guards: none (no change).
- Transcripts read: not read. The results artifact host (blob.core.windows.net) is blocked from the cloud session, and the log shows only pass/fail. A pass shows the reply did not state the missing part; it does not show whether the reply asked for it or only confirmed and moved on.
- Decision and one-line reason: no prompt change. Sol already leaves the missing part to the learner on this item, so phase 2 does not run. The scenario stays as a regression guard.
