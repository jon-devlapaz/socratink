# Model-written gauntlet listeners, run 2

Date: 2026-12-08 | Owner: Jon | Status: dropped (run 2 written guard; run 3 blind read)

## Question
After run 1 was dropped (experiments/2026-12-08-gauntlet-questions.md), are the listeners good enough when the writer keeps every key point to what the room taught?

## Change
Two fixes, one each side, from reading run 1:
- Writer (src/learning/gauntlet-writer.ts): 1 or 2 key points, each stated in the room's lesson or key ideas, so a learner who words the idea differently still meets it. The parser rejects a third point.
- Test: the lesson answer is written from the same grounding the writer had, lesson and key ideas. In run 1, the 8 rooms with no written lesson gave the answerer only the can-do line, and those rooms held 21 of the 25 misses (lesson rooms: 4 misses in 30).
Jon chose "Fix the writer, test again" (2026-12-08). Branch `claude/project-thread-qfhs0m`.

## Base and candidate
- Base: run 1, 44/70 lesson answers passed, 69/69 misconception answers failed, 69/70 written.
- Candidate: this branch at the commit that adds this file.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Run 1 (48116069548), above.

## Scenarios and runs
- Target: the same suite, `gauntlet-questions`, on the same 14 rooms of recursion and base-rates, 70 listeners, one run.
- Guards: written count; misconception answers must still fail (the fix must not make points so loose that a wrong answer passes).

## Measures
- The same round trip as run 1, with the grounding fix. Each miss is now printed in full to the job log.
- Blind read by Jon, as in run 1, only if the round trip passes.

## Keep rule
- Keep (merge PR 432) if: written at least 69/70; lesson answers pass at least 63/70; misconception answers fail at least 63 of those written; and the blind read finds zero wrong Teach lines and at most 2 other defects among 20 written items.
- Drop if any of those fails. Then the room gauntlet does not ship, and PR 432 is cut to the Your maps link and the gold rule for hand-written topics, or closed, as Jon picks.
- Only one more paid run on this question after this one, and only with Jon's word.

## Spend cap
- Provider and model: OpenAI, gpt-6.2-sol at low effort, OPENAI_API_KEY in the tutor-eval environment.
- Expected cost: about 350 short calls, the same as run 1. Not measured: no price lookup was done.
- Hard stop at: $5 for both runs together.

## Result
- Workflow run ids: 48129848200 (ref e84f81d, dispatched from main bc915f9).
- Target: lesson passed 64/70 (rule 63, pass), misconception failed 68/68 (pass), written 68/70 (rule 69, FAIL).
- Guards: both unwritten listeners (merge-sort #2, write-recursion #2) were provider errors, "Our servers are currently overloaded", not writer output the parser refused. The rule counts them anyway.
- Misses read (from the artifact Jon uploaded): 4. base-case #4, call-stack #4 and counting-cases #5 answers state both key points; the grader marked them missed (grader strictness). counting-cases #1 answer did not say "20 people are sick" (fair miss).
- Blind read: not done, because the written guard already failed.
- Decision and one-line reason: Drop by the pre-registered rule: written 68/70, the rule needed 69. Quality measures passed; the failure was two provider overload errors.

## Run 3 (the last allowed run, Jon's card "Last run, same code and rule", 2026-12-08)
- Workflow run id: 48141787423 (ref e84f81d, same code and keep rule as run 2).
- Target: lesson passed 66/70 (rule 63), misconception failed 70/70 (rule 63), written 70/70 (rule 69). All three pass.
- Misses (job log): recursive-step #4, call-stack #2, call-stack #4, counting-cases #5.
- Blind read (Fable as grader, on Jon's ask; sheet without key or prior marks): wrong Teach lines 0; other defects 6 of 20 written items (rule at most 2). K, a key point the question did not ask for: 4 (rare-vs-common numbers on a general question; cab numbers on a question with no numbers; empty-string base case on a first-letter question; a key point that repeats the premise). Q, numbers the question does not give: 2. The 5 hand-written items were all OK (Fable saw their source file, so not blind on those).
- Decision: drop by rule. Blind read found 6 defects, the rule allows 2. Main class: key points ask for facts or numbers the question does not ask for. No more paid runs under this pre-registration.
