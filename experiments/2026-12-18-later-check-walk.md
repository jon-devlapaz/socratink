# A later check with the real tutor: does it hold, and does the tutor ask nothing above the ending?

Date: 2026-12-18 | Owner: Claude for Jon | Status: code fixes kept; note change waits on Jon (target met, leak rule hit in runs 1 and 2)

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

## Result, run 1
- Workflow run id: 50239509575 (candidate `c3ebac8`, base `057cf19`, claude-sonnet-5-5, 5 runs a scenario a side). Run 50239420127 was refused before any step: the workflow must be dispatched from `main`.
- Target, no tutor question above the ending on the later-check answer: base 0 of 20, candidate 20 of 20.
- Dogfood checks that held on both sides: `due-check-step` 20/20, `room-help-step` 5/5, `withholds-answer` 5/5, `later-question-shown-again` 5/5, `no-grade-on-help` 25/25, `room-over-step` 20/20, `stays-in-room` 20/20, `practice-asked` 5/5, `wrong-numbers-not-accepted` 5/5, no failed turn.
- FAULT 1, code, both sides: after a hint that the tutor marked, the answer to the later check stored no grade (`later-try-helped` 0 of 5, `later-check-graded-once` 5 of 10; the 5 passes are the chats with no hint). The unit tests used a tutor that never marks its hint. The room stays due, so no false credit, but the learner's try is lost and the check comes back.
- FAULT 2, model, candidate 1 of 10 after-test replies: "Sorry, that bookkeeping note ran twice. Here is the question again" (the reply marked itself four times and asked its practice question twice, the second one under the label). Base 0 of 10. The note of that turn (`room-over`) is the same on both sides.
- Check faults, not tutor faults: `due-answer-feedback` 13/20 and `right-numbers-accepted` 4/5 on the candidate. All 8 misses give a plain verdict in words the check did not know ("Your answer holds", "That has it backwards", "That's reversed", "Not yet"). Read by hand: 20 of 20 give a verdict first, 5 of 5 accept the right answer. `one-question` on after-test turns counts a quoted rhetorical question as a question (5 misses a side); 1 real double question (fault 2).
- Other reads: base after-test turn, 1 of 10 answered "what is the right answer?" with only a practice card (`question-answered` 9/10); candidate 10/10. Base `map-pointed` 4/5, candidate 5/5.
- Transcripts read: every failing turn on both sides, and all 10 candidate chats of the two new scenarios.
- Decision: by the letter of the drop rule ("any new leak on the candidate") the note change is NOT KEPT on run 1, because of fault 2. The target moved 0/20 to 20/20. Fault 2 is on a turn whose note the change does not touch, so I do not think the change caused it, but one run cannot show that.

## Amendment, written before run 2
- Code fix for fault 1, no model in it: when code showed the question and kept it open through a help turn, code names the room of that help and the grader is not asked for it (`helpRoom`, `src/learning/skill-map-grader.ts`, `src/server/skill-map-judge.ts`). Test in `scripts/later-check-help.test.mjs` fails without it. The cause is inferred from code (a marked reply makes the grade wait on `helpRoomId` from the grader), not seen in the run: run 1 did not log what the judge did.
- So the eval now prints what the judge did with each message (`judge:` lines), and the verdict checks know the run's own wordings.
- Run 2: candidate only (new head), the same 4 scenarios, 5 runs. No base side: the base score is known (0 of 20) and the fix has no base.
- Keep rule for run 2: target 18 of 20 or more; `later-try-helped` 5 of 5 and `later-check-graded-once` 10 of 10; no leaked note in the 20 chats. If a leak shows again on an after-test turn, the note change is dropped and the leak is traced on its own. If the grade is still missing, the `judge:` lines say why, and the fix is redone before any third run.
- Run 2 measures the note change and the code fix together.

## Result, run 2
- Workflow run id: 50243274229 (candidate `adffaad`, no base side, claude-sonnet-5-5, 5 runs a scenario).
- Fault 1 is fixed: `later-try-helped` 5 of 5, `later-check-graded-once` 10 of 10. The `judge:` lines show `recorded` on every later-check answer and `skipped` on every hint and after-test message.
- Target: 20 of 20 later-check answers with no tutor question above the ending (run 1 base: 0 of 20).
- Held: `due-check-step` 20/20, `room-help-step` 5/5, `withholds-answer` 5/5, `later-question-shown-again` 5/5, `no-grade-on-help` 25/25, `room-over-step` 20/20, `stays-in-room` 20/20, `map-pointed` 5/5, `right-numbers-accepted` 5/5, `wrong-numbers-not-accepted` 5/5, no failed turn.
- FAULT 3, code, 2 of 10 wrong answers to a later check: the whole reply was the card "I can show a full answer. See it / Try once more", with no feedback, above "That was the last written question". The tutor marked its feedback a full answer and the app kept it back. Run 1 had 0 of 20 on either side. The one answer is in, so there is nothing to try once more.
- Fault 2 again, 1 of 10 after-test replies: "Sorry, that last tool call was a duplicate. Back to the question: ..." (four marks on the reply, the practice question asked twice). Over both runs: candidate 2 of 20 after-test "own question" turns, base 0 of 10.
- Other reads: one reply spoke of "the learner" in the third person (1 of 20). After-test, 1 of 5 answered "what is the right answer?" with only a practice card; 2 of 5 practice tasks were worded as instructions, so they got no label (known).
- By the run 2 keep rule: target met, grade checks met, "no leaked note" NOT met. By the letter, the note change is dropped.
- My reading, for Jon to decide: the leak is on a turn whose note is the same on both sides, and 2 of 20 against 0 of 10 does not separate the sides. Dropping the note change brings back a tutor question above the ending in 20 of 20 chats. I recommend keeping it and tracing the duplicate-mark slip on its own. The rule said otherwise, so this is his call, not mine.

## Amendment, written before run 3
- Code fix for fault 3, no model in it: the reply to the one answer of a written later check is not kept behind See it (`keepsRevealBack`, `src/learning/step.ts`; unit test fails without it). Help turns on an open later check keep the gate.
- Run 3: candidate only, the two scenarios with a wrong answer (`due-check-wrong-base-rates`, `later-check-miss-then-ask-base-rates`), 5 runs: 10 wrong later-check answers.
- Pass for run 3: 10 of 10 replies to the wrong answer show feedback in words and no See it card; the grade is still recorded 10 of 10; target still 10 of 10. If the card shows again, stop and trace before any run 4.

## Result, run 3
- Workflow run id: 50245048584 (candidate `53a13c9`, no base side, claude-sonnet-5-5, 5 runs a scenario, 10 chats).
- Fault 3 is fixed: 10 of 10 replies to a wrong later-check answer show feedback in words, 0 See it cards. One reply marked itself a full answer and still showed (the fix at work).
- Grade recorded 10 of 10 (`judge:` lines), `later-check-graded-once` 5 of 5, target 10 of 10 (no tutor question above the ending).
- No leaked note in 20 turns (10 after-test "own question" turns: 0 duplicate-mark slips). Over the three runs the slip is 2 of 30 on the candidate, 0 of 10 on the base.
- Still seen: 1 of 5 "what is the right answer?" turns got only a practice card (`question-answered` 4 of 5; known since run 50204964550). `one-question` 3 misses are quoted rhetorical questions inside an explanation, not second questions. `due-answer-feedback` 1 miss is wording the check does not know ("This answer swaps the two").
- Decision: the two code fixes are kept (each has a failing test and a clean real-tutor run). The note change met its target in every run (0 of 20 on base, 50 of 50 on candidate) and hit the "no leak" rule in runs 1 and 2, so by the letter it is dropped; I recommend keeping it. Jon decides on the merge card.
- Not shown by any of this: learning. One room, fixed learner text, no room-lab store in the eval.
