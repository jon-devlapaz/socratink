# Does the real tutor keep a written question open on a help turn?

Date: 2026-12-15 | Owner: Claude for Jon | Status: planned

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
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target:
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
