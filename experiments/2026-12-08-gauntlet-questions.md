# Model-written gauntlet listeners

Date: 2026-12-08 | Owner: Jon | Status: dropped

## Question
Are listeners the model writes for a map room (src/learning/gauntlet-writer.ts) good enough that beating all five means the room is known, so a gold room is earned?

## Change
Every named map room gets a gauntlet once its 1-day check is done; the production tutor model writes each listener from the room's title, can-do line, and, for library maps, its lesson and key ideas. Branch `claude/project-thread-qfhs0m`. See 2026-12-08-voice-gauntlet.md, Amendment 3.

## Base and candidate
- Base: the hand-written gauntlet topics (gauntlet-content.ts), the bar written listeners must meet.
- Candidate: written listeners for every room of the two library maps outside Jon's dogfood: recursion (7 rooms) and base-rates (7 rooms), 5 listeners each, 70 in all.
- Commit at pre-registration: the commit that adds this file.

## Base score now
No run yet. Hand-written listeners were read by Jon and dogfooded (dialogue-room findings, 2026-12-08); none had a wrong Teach line.

## Scenarios and runs
- Target: `pnpm eval:tutor:ci --suite gauntlet-questions --ref claude/project-thread-qfhs0m` (evals/tutor/gauntlet-questions.ts). One run, 70 listeners, about 350 calls.
- Guards: every listener is written (a valid shape within two tries); median time to write and round-trip one listener.
- Not run on AI agents or Utilitarianism: Jon reading those questions would be restudy inside his dogfood.

## Measures
- Round trip, per listener: the model answers the first question from the lesson alone (should pass the grader), and as a learner who holds the listener's misconception (should fail).
- Blind read by Jon: 25 items, 20 written listeners mixed with the 5 hand-written opportunity cost listeners, sources hidden. Marks: wrong Teach line, key point not needed, question the lesson cannot answer.
- The blind read decides if the two disagree: it is a person reading what a learner will see.

## Keep rule
- Keep (merge) if: 70 of 70 written; lesson answers pass at least 63 of 70; misconception answers fail at least 63 of 70; and in the blind read, zero wrong Teach lines and at most 2 other defects among the 20 written items.
- Drop if: any wrong Teach line, or more than 2 defects in 20, or either round-trip count under 63. Then the room gauntlet stays off and only the hand-written topics remain.
- Ties go to the base. A miss means "not shown", not "the writer is bad".

## Spend cap
- Provider and model: OpenAI, gpt-6.2-sol at low effort (the production tutor), OPENAI_API_KEY in the tutor-eval environment.
- Expected cost: about 350 short calls, under $3.
- Hard stop at: $5 for this experiment.

## Result
- Workflow run ids: 48116069548 (main bc915f9 harness, ref 409a897, gpt-6.2-sol). An earlier dispatch, 48085067440, was refused by the environment before any call.
- Prompt hash: not recorded (prompt in src/learning/gauntlet-writer.ts at 409a897).
- Target: lesson passed 44/70, misconception failed 69/69 written, written 69/70 (base-rate-neglect listener 2 unwritten).
- Guards: median 9.2 s to write and round-trip one listener.
- Misses cluster in merge-sort (4 of 5), updating (4 of 5), base-rate-neglect, rare-vs-common, judge-evidence: rooms whose questions likely ask beyond the short lesson. Not read item by item: the artifact host is blocked from the cloud session.
- Blind read: not run. The keep rule already failed.
- Decision and one-line reason: dropped. Lesson answers passed 44/70, under the pre-registered 63, so the written key points often ask more than the room taught; the room gauntlet does not merge in this form.
