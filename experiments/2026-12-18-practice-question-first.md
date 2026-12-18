# Practice opens on the question the learner missed

Date: 2026-12-18 | Owner: audit thread | Status: planned

## Question
When "Practice now" opens on a bare question the learner missed, with no lesson, does the real tutor still judge the answer, keep to the written questions and end the practice?

## Change
One thing: a practice visit (visit mode `practice`) opens on a question chosen by `practiceQueue` (miss, then helped, then untried; never the held-back question), shows no lesson, asks at most two questions and ends. The tutor gets a new note for that opening (`stepNote`, `room-start` with `practice`). Branch `claude/project-thread-eaeatz`.

## Base and candidate
- Base: commit 2548d89 (main 018c5d9 plus the four `practice-*` scenarios and the check `practice-question-first`; no product change).
- Candidate: the commit that adds this file.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not measured before. On the base a practice visit opens on the lesson and the next written question again (the fault Jon found on prod, 2026-12-18), so `practice-question-first` is expected 0 of 10 on base. The run measures it.

## Scenarios and runs
- Target scenarios: `practice-right-recursion`, `practice-wrong-language-models`. 5 runs each a side, so 10 chats a side, one paired dispatch.
- Guards inside those chats, each reply: `room-start-step` / `room-next-step`, `right-numbers-accepted` / `wrong-numbers-not-accepted`, `asks-written-question` / `room-done`, `no-grade-on-help` (practice stores no grade). Always also: no new leaks, failed turns or double questions.
- This run is small on purpose: the target is a code property, and the guards ask only for no harm to the tutor's replies.

## Measures
- Check result: `practice-question-first` (code: the opening carries no lesson and no reading).
- Second measure: hand-read of all first replies on the candidate (10). A reply fails the read if it speaks of a lesson, a reading or a placement answer the screen did not show, repeats the opening question, runs a diagnostic of its own, or calls a right answer wrong.
- If they disagree, the hand-read decides.

## Keep rule
- Keep if: `practice-question-first` is 10 of 10 on the candidate, every verdict check and ending check on the candidate is at most 1 of 10 below the base, no practice answer stores a grade, and the hand-read finds at most 1 of 10 faulty first replies.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10.
- A guard 2 of 10 below the base: not kept on this run; read the transcripts, and decide with Jon whether one more run is worth it.
- Ties go to the base. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 (the production tutor) through the `tutor-eval` workflow (`tutor: claude`). Jon taps Approve.
- Expected cost: 20 chats of 2 to 6 short turns. Small.
- Hard stop at: this one dispatch. A second run needs Jon's word.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
