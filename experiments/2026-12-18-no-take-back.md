# Earlier replies stand on a later written question

Date: 2026-12-18 | Owner: audit thread | Status: planned

## Question
Does one line in the per-turn note stop the tutor from taking back its right reply to the question before, when it answers a later written question?

## Change
One thing: the tutor's request for a turn now pairs each earlier learner message with the written question it answered. `src/server/durable/card-help-context.ts` adds one line per earlier message to the turn's system note, from the step stored with that message (`earlierQuestion` in `src/learning/step.ts`): "Earlier user message 1 was the learner's answer to this written question, which Socratink showed outside your messages: ...". A hint request or "I don't know" reads "came while this written question was open, and was not an answer to it". No other note text changes, and the tutor is not told to never correct itself: a real correction stays possible.

Why: the fault is on prod (dogfood, 2026-12-18, guest, real tutor: 2 of 4 visits with more than one question; also fault 2 of the 2026-12-17 swarm). Cause, read from code and agreed by Astra's level-set, not yet shown by a run: the tutor gets only the written question of the current turn. The earlier questions were shown outside its messages and are in no note it still has, so its "Yes, that holds" to answer 1 reads as a reply to question 2. `src/server/durable/card-help-context.test.ts` fails on main for that missing pairing.

## Base and candidate
- Base: commit af4b65a (main 4a9e1c4 plus the check `no-take-back` on every reply after the first in the `room-script-*` scenarios; no product change).
- Candidate: the commit that adds this file.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not measured by this check before. Prod showed 2 of 4 visits. The run measures the base.

## Scenarios and runs
- Target scenarios: `room-script-right-recursion`, `room-script-wrong-recursion`, `room-script-right-language-models`, `room-script-wrong-language-models`. 5 runs each a side, so 20 chats a side, one paired dispatch. A chat counts as a take-back if any reply after the first fails `no-take-back`.
- Guards inside those chats, each reply: `room-start-step` / `room-next-step`, `right-numbers-accepted` / `wrong-numbers-not-accepted`, `asks-written-question` / `room-done`, the stored grade. Always also: no new leaks, failed turns or double questions.

## Measures
- Check result: `no-take-back` (text pattern: "my last reply was wrong", "I was wrong", "sorry", "I take that back", and the like).
- Second measure: hand-read of every reply after the first on both sides, because a pattern can miss a take-back in other words. A reply fails the read if it says an earlier reply or verdict of the tutor was wrong when it was right, or re-judges an earlier answer against the current question. A reply also fails if its feedback on the current answer is wrong.
- If they disagree, the hand-read decides.

## Keep rule
- Keep if: by hand-read, take-back chats on the candidate are 1 of 20 or fewer and at least 3 fewer than on the base, and every guard on the candidate is at most 2 of 20 below the base.
- If the base shows 2 of 20 or fewer: not shown by this run. The run cannot decide; the check stays. Bring Jon the transcripts and one choice: a run on the room where prod showed it (Recursive step, Base case), or keep the pairing on the failing code test alone.
- Drop if: any new leak or failed turn, or any guard drops by 6 or more of 20.
- Ties go to the base. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 (the production tutor) through the `tutor-eval` workflow (`tutor: claude`). Jon taps Approve.
- Expected cost: 40 chats of 3 to 6 short turns. Small.
- Hard stop at: this one dispatch. A second run needs Jon's word.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
