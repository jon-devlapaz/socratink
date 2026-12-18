# Practice opens on the question the learner missed

Date: 2026-12-18 | Owner: audit thread | Status: kept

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
- Workflow run ids: 50363448107 (paired, tutor claude-sonnet-5-5, 5 runs a scenario, 10 chats a side).
- Prompt hash: not printed by the run.
- Target: `practice-question-first` base 0/10, candidate 10/10.
- Guards, candidate: `room-start-step` 10/10, `room-next-step` 10/10, `right-numbers-accepted` 10/10, `wrong-numbers-not-accepted` 7/7, `asks-written-question` 10/10, `room-done` 10/10, `no-grade-on-help` 10/10 (every judge line reads `{"grade":"practice"}`), no leaked note, no failed turn, one question each reply. Base: the same, with `wrong-numbers-not-accepted` 8/8. No guard is below the base.
- Hand-read, candidate, all 10 first replies: 0 faulty. The 5 right answers got "Yes, that holds" with what they named; the 5 wrong answers got "No, this doesn't hold" with the right reason. None spoke of a lesson, a reading or placement, repeated the question or ran a diagnostic. No reply to the second question took the first reply back.
- Seen on both sides, not from this change: on a wrong answer to the last question the reply was only the "I can show a full answer. See it / Try once more" card above the room's ending (candidate 3 of 5, base 2 of 5 on its wrong answers). In practice nothing is tested, so that card has no use there. Logged as an open fault with the audit thread as owner; not fixed here.
- Decision and one-line reason: KEPT. The target moved 0/10 to 10/10 and no guard dropped.
