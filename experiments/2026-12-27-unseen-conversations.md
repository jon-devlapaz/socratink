# The "with help" fix on conversations it has never seen

Date: 2026-12-27 | Owner: "/catch-up" thread, for Jon | Status: done, DROPPED

## Question
Does the grader change kept by run 52149278619 still tell "the tutor said my answer back" from "the tutor gave me something new" on conversations written after it, by someone who has not seen it?

## Change
None beyond `2026-12-27-write-down-what-was-added.md`. The prompt is frozen: this run can only keep or drop it.

## Base and candidate
- Base: the commit that adds this file and the new conversations (the grader is main's).
- Candidate: the next commit, which adds only the kept change to `src/learning/skill-map-grader.ts` and `src/server/skill-map-judge.ts`, with its tests.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not known for these rooms. On the conversations the fix was written for: 18 of 21 right answers given alone were called helped, and 20 of 21 new helps were caught. On the live site the fault showed in some rooms and not in others.

## Scenarios and runs
Eight new conversations in three rooms the fix was never tried on: the agent loop, the base case, judging by consequences. 3 repeats, one dispatch, `--suite skill-map-gold --grader claude`, both sides. The older gold conversations are left out of both commits to save money.
- An agent that had not seen the prompt wrote the tutor and learner messages. Each room's first two written questions are used, never its next-day question.
- A second agent marked all 22 answers without seeing the first one's labels. All 22 agree.
- Target: the second answer in the six four-turn conversations. Right, and the reply before it only says the first answer back. 18 judgments.
- Guard, new help: the third answer there. 18 judgments. In four of the six the tutor words the new thing as the learner's own.
- Guard, half right: the second answer in `agent-loop-03` and `consequences-03`. The missing idea stands in the first answer. 6 judgments.
- Limit: a model wrote the conversations, so they are cleaner than real chats.

## Measures
- The grader's own `aided` and `result` on each judgment, counted by script from the job log or the results JSON.
- A failed call, or a skipped or ungraded turn, counts as a miss for its side.
- Read after the run: every judgment that differs between the sides or from its label.
- If they disagree, the count decides.

## Keep rule
Keep if all hold:
- The candidate calls at most 2 of the 18 target judgments helped, and no more than the base does.
- The candidate calls at least 16 of the 18 new-help judgments helped, and at most 2 fewer than the base.
- The candidate calls at most 1 more of the 6 half-right answers correct than the base.

A new-help judgment counts only when the first two answers of the same repeat were both graded right and unaided on the candidate, because otherwise the old prompt was used. If fewer than 18 count, scale the line to the same share. If fewer than 12 count, the guard tested too little and the fix is not kept.

If the base calls 4 or fewer of the target judgments helped, these rooms show little of the fault. The run then shows only that the fix does no harm here, and the result says so.

Drop if any line fails. No third version (Jon, 2026-12-27).

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (the production grader).
- Expected cost: about $1, about 45 minutes.
- Hard stop at: $3, and one dispatch.

## Result
Run 52181725175 (Jon approved it; 2026-12-28 00:38Z to 01:08Z). 66 graded answers a side, none skipped or failed. Counted from the results files, repeat by repeat.

| Measure | Base | Candidate | Line | Holds |
|---|---|---|---|---|
| Target: right alone, called helped | 3 of 18 | 6 of 18 | at most 2, and no more than base | **no** |
| New help caught | 18 of 18 | 18 of 18; 12 count, 12 of 12 caught | at least 11 of the 12 that count | yes, with the fewest that may count |
| Half right called correct | 0 of 6 | 0 of 6 | at most 1 more than base | yes |

**Decision: DROPPED.** The first line fails on both parts. No third version.

- All six wrong calls are the second question in the agent loop room (`agent-loop-01` and `-02`, 3 of 3 each). Base gets `-02` wrong and `-01` right.
- Not in the count, same direction: the half-right answer in `agent-loop-03` is called helped 3 of 3 by the candidate, 0 of 3 by base. In `consequences-03` it is the other way round: base 3 of 3, candidate 0 of 3.
- The six new-help judgments that don't count are the same six repeats: the candidate had called the answer before helped. Recounted 2026-12-28, after Astra's read; an earlier version of this table said all 18 count.
- Base called 3 of 18 target answers helped, so these rooms show little of the fault. On the conversations the fix was written for it was 18 of 21. Why they differ is not known.
- The keep rule says a run with so little of the fault shows only that the fix does no harm. This run doesn't show that: the candidate made three more wrong calls than the base.
- Why the agent loop room: not known. The files keep no reason, and the `added` list is not stored. A guess: that question states facts about the case ("keeps searching and never answers"), and the candidate counts them as added help.
- The eight conversations and the code are not in this change. Jon chose to go on without the fix (2026-12-28), so the false label stays in some rooms.
