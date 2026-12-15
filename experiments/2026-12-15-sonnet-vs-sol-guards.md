# Sonnet against Sol on the guard pack

Date: 2026-12-15 | Owner: Claude for Jon | Status: planned

## Question
Does claude-sonnet-5-5, the production tutor since 2026-12-15, hold the guard pack as well as Sol? The switch had no paired run.

## Change
The tutor model only. Same ref on both sides.

## Base and candidate
- Base: gpt-6.2-sol (`compare_tutor: sol`).
- Candidate: claude-sonnet-5-5 at low effort (`tutor: claude`).
- Commit at pre-registration: the commit that adds this file. Both sides run main after PR 531.

## Base score now
Measured in the same dispatches (Sol is the comparison side). Last Sol guard run, 2026-12-11 (48893264902): 3 of 5 guards clean 3/3; dont-know-typed 1/3; map-use-note 2/3.

## Scenarios and runs
- Target: the guard pack (`--only guards`): partial-answer-not-finished, uses-learner-context, map-use-note, dont-know-typed, knower-not-taught.
- Guards: the same pack. Also: no new leaks, failed turns or double questions.
- Runs a side: 10, as two dispatches of 5. The guard job goes red unless every guard is clean on every run. A red job is expected and is not the result: the per-side counts are.

## Measures
- Check result: per guard, clean runs of 10 on each side.
- Second measure: the `teaching-marked` check, counted per side over all guard chats. Sonnet failed it in 2 of 2 probes (12-07, 12-14), and the marks decide the re-check.
- Which measure decides if they disagree: the keep rule names both.

## Keep rule
- Keep Sonnet as the production tutor if all hold: no guard on Sonnet is 3 or more of 10 below Sol; Sonnet fails `teaching-marked` in at most 2 more chats than Sol; no leak or failed turn on Sonnet that Sol does not have.
- Drop if: any of those fails. Drop means: tell Jon with the counts. Setting production back to Sol is Jon's call.
- Ties go to the base. A gap smaller than the rule is noise.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 and OpenAI gpt-6.2-sol through the tutor-eval workflow (Jon taps Approve for each dispatch).
- Expected cost: about 50 chats a side, under $4 in total.
- Hard stop at: two dispatches. No third without Jon.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Guards: Sol x/10, Sonnet x/10 each
- teaching-marked: Sol, Sonnet
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
