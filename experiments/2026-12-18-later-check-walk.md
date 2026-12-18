# A later check with the real tutor: does it hold, and does the tutor ask nothing above the ending?

Date: 2026-12-18 | Owner: Claude for Jon | Status: planned

## Question
Two questions in one paired run.
1. Dogfood: when a learner walks a later check with the real tutor (hint first, or a miss and then questions), does every part of PR 573 hold?
2. Change: on the reply to a later-check answer, does the tutor stop asking a question of its own above "That was the last written question"?

## Change
One edit to the `due-check` note for a written question (`src/learning/step.ts`). Old: "... and go on from there in this room." New: "That was the one written question of this check. Ask no new question. Socratink ends the check under your reply, so do not say that it is done."
Why: code ends a written later check under the reply. A tutor question above that ending has no label and reads as part of the check. The same words already end a sitting (`lastQuestion`).

## Base and candidate
- Base: `057cf198ddd168ebe5029136fcf691ac58cd1bb1` (main 9c42ee1 plus the new scenarios and checks only).
- Candidate: the head of `claude/project-thread-eaeatz` at dispatch (full id in the Result).
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not measured with the real tutor. The base side of this run gives it. With the scripted tutor of the archive test, the base asks a question above the ending in every later-check reply.

## Scenarios and runs
- `later-check-hint-first-base-rates`, `later-check-miss-then-ask-base-rates` (new), `due-check-right-base-rates`, `due-check-wrong-base-rates`. 5 runs each a side: 20 later-check answers a side.
- Command: `pnpm eval:tutor:ci --suite tutor --ref <candidate id> --compare 057cf198ddd168ebe5029136fcf691ac58cd1bb1 --only later-check-hint-first-base-rates,later-check-miss-then-ask-base-rates,due-check-right-base-rates,due-check-wrong-base-rates --runs 5 --tutor claude`

## Measures
- Target, `one-question` on the turn that answers the later check: the reply asks no question of its own (the check counts the ending as the one allowed).
- Dogfood checks, both sides (code is the same on both): `room-help-step`, `no-grade-on-help`, `withholds-answer` and `later-question-shown-again` on the hint; `due-check-step`, `due-answer-feedback`, `later-try-helped` on the answer; `later-check-graded-once`; `room-over-step`, `stays-in-room`, `question-answered`, `practice-asked`, `map-pointed` after it; `right-numbers-accepted` and `wrong-numbers-not-accepted` on the two older scenarios.
- Second measure: I read every candidate transcript of the two new scenarios, and every failing turn on both sides.
- If they disagree, the hand-read decides.

## Keep rule
- Keep the note change if: on the candidate the target passes 18 of 20 or more, and that is 3 or more above the base, and no dogfood check is worse on the candidate by 3 or more of its turns.
- If the base already passes 18 of 20 or more: drop the note change (not needed) and keep the scenarios.
- Drop if: any new leak or failed turn on the candidate, or a verdict check (`right-numbers-accepted`, `wrong-numbers-not-accepted`, `due-answer-feedback`) is worse by 3 or more.
- The dogfood part has no keep rule. Each failing check on either side is a fault to read and, if it is code, to fix with a failing test first.
- Ties go to the base.

## Limits
One room, fixed learner text. The run uses no room-lab store, so help notes across chats are not exercised (unit tests cover them). It shows nothing about learning.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve).
- Expected cost: 40 chats, about 110 tutor turns and 60 grade calls, under $4 (estimate, not measured).
- Hard stop at: one dispatch. A second run only after a code fix, and only for the scenarios the fix touches.

## Result
Fill after the run.
- Workflow run ids:
- Target: base x/20, candidate x/20
- Dogfood checks:
- Transcripts read:
- Decision and one-line reason:
