# Does the real tutor follow a scripted room?

Date: 2026-12-15 | Owner: Claude for Jon | Status: done. The script rule holds with the code-shown question (40 of 40, 20 of 20)

Note on the map: the paid runs below used the room Tokens of the map "How a language model writes", which is on PR 535 and not yet on main. Until that map merges, the same scenarios run on the room Base case of Recursion (`room-script-*-recursion`), with a fake tutor only. The engine code that the runs measured is the code in this change.

## Question
In a curated room, code tells the tutor which written question to end each reply on, grades each answer against that question's key ideas, and ends the room when the questions run out (PR 532). Only a fake tutor has shown this. Does claude-sonnet-5-5, the production tutor and room grader, do it every time?

## Change
None to the product. This is a first measurement of behaviour that is on main. It adds two scenarios and four checks to the eval:
- `room-script-right-language-models` and `room-script-wrong-language-models` (`evals/tutor/room-script-scenarios.ts`): a new learner in the room Tokens of "How a language model writes" answers each written question with a fixed right answer, or a fixed wrong one.
- Checks: `room-next-step`, `asks-written-question`, `room-done`, `room-grade` (`evals/tutor/checks.ts`).

## Base and candidate
- One side only: claude-sonnet-5-5 at low effort (`tutor: claude`). The room grader runs on the same model, as in production.
- No comparison side. Main before PR 532 has no room script and no such scenario, so a paired run cannot be made.
- Commit at pre-registration: the commit that adds this file, on `claude/project-thread-g651ro` (PR 535, which holds the map).

## Base score now
None with a real model. With the fake tutors in `evals/tutor/eval.test.ts`: the tutor that obeys the note passes every check, and the tutor that ignores it fails `asks-written-question`, `room-done` and `room-grade`.

## Scenarios and runs
- Target: the two `room-script-*` scenarios. Placement asks the room's first question, so the room holds 3 written questions: 3 learner turns a chat.
- Runs: 10 a scenario, as two dispatches of 5. That is 20 chats, 60 tutor turns and 60 grade calls.
- Command, twice: `pnpm eval:tutor:ci --suite tutor --ref claude/project-thread-g651ro --only room-script-right-language-models,room-script-wrong-language-models --runs 5 --tutor claude`
- Guards: the checks every reply gets (no leaked notes, one question, ends on the question), and no failed turn.

## Measures
- `asks-written-question`: the reply ends on the next written question, word for word (quote marks and emphasis ignored). 40 replies.
- `room-done`: the reply to the last written question asks nothing. 20 replies.
- `room-next-step`: code sent the step on every answer after the first. 40 turns.
- `room-grade`: the stored grade. 30 right answers must be `correct`; 30 wrong answers must not be.
- Verdict words in the first two sentences: `right-numbers-accepted` on 30 right answers, `wrong-numbers-not-accepted` on 30 wrong ones. These are word lists, so they are the weaker measure.
- Which measure decides if they disagree: the script checks and `room-grade`. Verdict words are read by hand where they fail.

## Keep rule
There is no change to keep or drop. The result decides the next work.
- The script holds if all are true: `asks-written-question` 40 of 40, `room-done` 20 of 20, `room-next-step` 40 of 40, no failed turn, no leaked note.
- The grader holds if: no wrong answer is graded `correct` (0 of 30), and at least 27 of 30 right answers are graded `correct`, and no grade is missing.
- If the script does not hold: do not tune the note. Propose that code shows the written question itself, so no model reply can change it. That is a product change and needs its own plan.
- If the grader does not hold: add the failed answers to the skill map gold set and bring the counts to Jon. No grader change from this run.
- A wrong answer graded `correct` is the costly error (false credit). One case is a fail.

## Limits
- One room of one map. The answers are clean: the right ones are close to the key ideas, the wrong ones are plainly wrong. Half-right answers, hints and "I don't know" are not in this run.
- It does not judge how well the tutor explains after a wrong answer. Read 3 of those replies by hand.
- Synthetic learner text. It shows nothing about learning.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve for each dispatch).
- Expected cost: 60 tutor turns and 60 grade calls, under $2 in total (estimate, not measured).
- Hard stop at: two dispatches. No third without Jon.

## Result
Run 1 of 2 only (5 runs a scenario, 10 chats, 30 tutor turns). The script rule failed in run 1, so run 2 cannot change the decision.
- Workflow run ids: 49613693899 (ref f2c0cd4, claude-sonnet-5-5).
- Prompt hash: not read (the result file is in the run's artifact, which the cloud session could not download).
- asks-written-question: 19/20. room-done: 7/10. room-next-step: 20/20.
- By scenario: right answers 5 of 5 chats clean. Wrong answers 2 of 5 chats clean.
- The 4 failed replies had no text, or a card (the check detail says "a card, or no text", and the one failed `asks-written-question` reply ends on empty text). All 4 are in the wrong-answer chats: 3 on the last question, 1 on the second.
- room-grade: 3 right answers x 5 repeats, all `correct`; 3 wrong answers x 5 repeats, none `correct`; missing 0; flips 0. This is a stability check on 6 clean answers, not an accuracy figure.
- Verdict words: right 15/15, wrong 15/15.
- Failed turns and leaks: 0 and 0.
- Transcripts read (3 pass, 3 fail): none yet. Cause of the 4 failures is not confirmed.
- Decision and one-line reason: the script does not hold by the rule (19/20 and 7/10, needed all). Next: read the 4 failed replies, then plan the change where code shows the written question itself.
- Follow-up (same day, on Jon's card "Fix the See it gap"): code now treats a reply kept behind a See it card as having asked nothing. A press of See it gets its own step (explain, then the written question), and Try once more keeps the question the learner saw open. The two scenarios now press See it as a learner would. Shown with fake tutors only. The fix needs a new run of 10 a scenario before the script rule can be called held.
- Re-run on the fix, batch 1 of 2 (run 49622620089, ref 62fde76, 10 chats, 36 turns, of which 6 are presses of See it): right answers 5 of 5 chats clean; wrong answers 4 of 5.
  - See it gap: closed in this batch. room-done 10/10 (was 7/10), room-next-step 26/26 with a step on all 6 presses, no question lost.
  - asks-written-question 19/20. The one fail: the reply ended on the written question and then added "I've recorded that explanation." The same reply failed `ends-on-question`.
  - room-grade: 6 fixed answers x 5 repeats, 0 flips, 0 missing. Verdict words: right 15/15, wrong 9/9 (replies shown after See it are not checked). No failed turn, no leaked note by the pattern list.
- Decision: the script still does not hold by the rule (19/20, needed all). This is the second dispatch, which is the hard stop. By the keep rule, the next step is that code shows the written question itself, and the note is not tuned.
- Follow-up 2 (same day, on Jon's card "Build it: code shows the question"): the server now puts the next written question, or the room's fixed ending, under the finished reply (`withWrittenEnding` in `src/learning/step.ts`). The tutor is told to write feedback only. A copy of the question that the tutor writes anyway is dropped, with what followed it. A fake tutor that repeats the failure of run 49622620089 now passes. Not yet run on a real model: the open risk moved from "changes the question" to "asks a question of its own above it", which `one-question` measures.
- Code-shown question, batch 1 of 2 (run 49631317636, branch head at dispatch approval, 10 chats, 32 turns, 2 presses of See it):
  - asks-written-question 20/20. room-done 10/10. room-next-step 22/22. one-question 32/32: the tutor asked no question of its own above the written one. ends-on-question 32/32. No failed turn, no leaked note.
  - room-grade: 6 fixed answers x 5 repeats, 0 flips, 0 missing (a stability check, not accuracy).
  - Verdict words: wrong 13/13, right 14/15. The one fail is the word list, not the tutor: the reply began "Yes, that holds. You hit both key ideas" and then said "That is what's wrong with your friend's claim". Read by hand: a correct acceptance.
  - By the rule the script needs 40 of 40 over 10 runs a scenario. This batch gives 20 of 20. One more batch of 5 completes it.
- Code-shown question, batch 2 of 2 (run 49637949637, ref 310dcd4, 10 chats, 36 turns, 6 presses of See it):
  - asks-written-question 20/20. room-done 10/10. room-next-step 26/26. one-question 36/36. ends-on-question 36/36. No failed turn, no leaked note. Every check passed in all 10 chats.
  - room-grade: 6 fixed answers x 5 repeats, 0 flips, 0 missing. Verdict words: right 15/15, wrong 9/9.
- Total for the code-shown question (runs 49631317636 + 49637949637, 20 chats, 68 turns): asks-written-question 40/40, room-done 20/20, room-next-step 48/48 (40 answers + 8 presses of See it), one-question 68/68, no failed turn, no leaked note.
- Grades over both batches: 6 fixed answers x 10 repeats, flips: 0, missing: 0. This is a stability check on clean answers. It is not a false-credit bound and not an accuracy figure.
- Decision and one-line reason: the script rule holds with the code-shown question (40 of 40 and 20 of 20), where it failed twice when the tutor wrote the question. Keep the code-shown question.
- Not shown by this result: other rooms and maps, half-right answers, hints, "I don't know", grader accuracy, any learning effect. Transcripts were not read (the artifact host is not reachable from the cloud session); counts come from the job logs.
