# Model-written gauntlet listeners, run 2

Date: 2026-12-08 | Owner: Jon | Status: planned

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
Fill after the run.
- Workflow run ids:
- Target: lesson passed x/70, misconception failed x/written, written x/70
- Guards:
- Misses read (from the job log):
- Decision and one-line reason:
