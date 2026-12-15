# Does the real tutor keep a written question open on a help turn?

Date: 2026-12-15 | Owner: Claude for Jon | Status: done. Tutor asked no own question 50 of 50; ending 49 of 50 (one empty reply, cause not known)

Note on the map: the paid runs below used the room Tokens of the map "How a language model writes", which is on PR 535 and not yet on main. Until that map merges, the same scenarios run on the room Base case of Recursion (`room-script-*-recursion`), with a fake tutor only. The engine code that the runs measured is the code in this change.

## Question
In a scripted room, when the learner asks for a hint, asks a question of their own or says "I don't know", does the real tutor do what the new notes say, so that the learner still ends on the right written question and no question is spent without an attempt?

## Change
A dogfood on 2026-12-15 found that every message in a scripted room counted as the answer (live since PR 532), and that on help turns the tutor was not told which question was on screen (PR 535 only). Code now decides, before the reply and with no model call:
- A hint, Try once more, See it, a steering key, a bare "ok", a short request or a question of the learner's own: a `room-help` step. The note names the open question. Code shows the same question again and stores no grade.
- "I don't know" or "just tell me": a `room-next` step with `noAttempt`. The tutor explains, and code shows the next written question (PEDAGOGY rule 3).
The code rules have unit tests. This run asks only what the real tutor writes on these turns.

## Base and candidate
- One side only: claude-sonnet-5-5 at low effort (`tutor: claude`), which is also the room grader.
- No comparison side: before this change the code spent the question on every one of these messages, whatever the tutor wrote, so a base run would measure nothing.
- Commit at pre-registration: the commit that adds this file, on `claude/project-thread-g651ro` (PR 535).

## Base score now
None with a real model. With the fake tutors in `evals/tutor/eval.test.ts`: the tutor that obeys the notes passes every check; the tutor with the known bugs fails `one-question` and `room-grade`.

## Scenarios and runs
- Target: `room-script-help-language-models` (`evals/tutor/room-script-scenarios.ts`). Five learner messages in the room Tokens: a right answer, "Can I get a hint?", a question of the learner's own, a right answer, "I don't know".
- Guards: `room-script-right-language-models` and `room-script-wrong-language-models`, which held 40 of 40 on the code-shown question, plus the checks every reply gets.
- Runs: 10 a scenario, as two dispatches of 5.
- Command, twice: `pnpm eval:tutor:ci --suite tutor --ref claude/project-thread-g651ro --only room-script-help-language-models,room-script-right-language-models,room-script-wrong-language-models --runs 5 --tutor claude`

## Measures
- `one-question` on the tutor's own words: on the 20 help turns and the 10 "I don't know" turns the tutor asks nothing of its own (the question code shows is the one question).
- `asks-written-question` / `room-done`: what the learner reads last is the right written question, or the room's ending. 50 replies.
- `room-help-step`, `room-next-step`, `no-grade-on-help`, `room-grade`: these follow from code and should never fail. A failure is a code fault, not a tutor result.
- The checks cannot see whether a hint gave the answer away. A reply that the tutor marks as a full answer is kept behind See it; an unmarked give-away is not measured here.
- Which measure decides if they disagree: `one-question` and `asks-written-question`.

## Keep rule
There is no change to drop: the code rules stay, because the old behaviour was wrong for every tutor. The result decides the notes.
- The notes hold if: `one-question` 50 of 50 on the target, `asks-written-question` + `room-done` 50 of 50, no failed turn, no leaked note, and both guards stay 20 of 20 and 10 of 10.
- If the tutor asks its own question on help turns: do not tune the note more than once. Propose that code drops a tutor question on a help turn, as it drops a copied written question now.
- Any new leak or failed turn, or a guard below its count: stop and bring it to Jon.

## Limits
- One room of one map, clean wording. The code rule for "a question of the learner's own" is a word list: it will miss some side questions (the question is then spent, as before) and may catch a rare answer phrased as a pure question (the question then stays open). Its real error rate needs Jon's own messages from traces.
- Synthetic learner text. It shows nothing about learning.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve for each dispatch).
- Expected cost: about 110 tutor turns and 90 grade calls, under $3 in total (estimate, not measured).
- Hard stop at: two dispatches.

## Result
Batch 1 of 2 (run 49652747813, ref 9f4a79c, 15 chats, 60 tutor turns).
- Target `room-script-help-language-models`: 4 of 5 chats clean.
  - `one-question` on the tutor's own words: 25 of 25 turns. On no help turn and no "I don't know" turn did the tutor ask a question of its own.
  - Ends on the right written question or the room's ending: 24 of 25. The one fail is the reply to the learner's own question in run 4: the check reads "the reply ends:" with nothing after it, so the learner's screen held no text there. No See it press followed (the chat has 5 turns), so it was not a kept reply.
  - `room-help-step` 10 of 10, `no-grade-on-help` 10 of 10, `room-next-step` and `room-grade` all pass: the code rules held.
- Guards: `room-script-right-language-models` 5 of 5 chats clean, `room-script-wrong-language-models` 5 of 5. No failed turn, no leaked note.
- Cause of the one fail: not known. The transcript is in the run's artifact, which the cloud session cannot download. A fake tutor that marks its help as a hint or as a full answer passes every check, so a kept reply does not explain it. The check now prints what an empty reply holds (card kind, parts), so the next batch names the cause in the job log.
- By the keep rule the notes need 50 of 50 over two batches. This batch has 24 of 25, so the rule cannot hold. Batch 2 is still useful: it shows whether the empty reply repeats, and what it is.
- Batch 2 of 2 (run 49658891691, ref 898c3f7, 15 chats, 63 tutor turns): every check passed in all 15 chats. Target 5 of 5 chats clean, both guards 5 of 5. The empty reply did not repeat, so the new failure message printed nothing.
- Total over both batches (30 chats, 123 tutor turns):
  - Target: `one-question` 50 of 50 help and "I don't know" turns with no question of the tutor's own. Ends on the right written question or the room's ending: 49 of 50. `room-help-step` 20 of 20, `no-grade-on-help` 20 of 20. 9 of 10 chats clean.
  - Guards: right answers 10 of 10 chats clean, wrong answers 10 of 10. No failed turn, no leaked note.
- Transcripts read (3 pass, 3 fail): none (the artifact host is not reachable from the cloud session).
- Decision and one-line reason: the notes hold on what the tutor writes (50 of 50 with no own question). The pre-registered rule also needed 50 of 50 on the ending and got 49: one reply with no text, seen once, cause not known. By the rule the notes are not tuned. The empty reply is an open fault to watch: the check now names what such a reply holds, and the next real run or Jon's own use will show whether it returns.
