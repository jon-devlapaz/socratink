# Earlier replies stand on a later written question

Date: 2026-12-18 | Owner: audit thread | Status: not shown (run 1)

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
- Workflow run ids: 50383628965 (paired, tutor claude-sonnet-5-5, 5 runs a scenario, 20 chats a side).
- Prompt hash: not printed by the run.
- Target: take-back chats base 0/20, candidate 0/20, by the check `no-take-back` (base 26 replies, candidate 22) and by hand-read of every reply after the first on both sides.
- Guards, candidate: `room-start-step` 20/20, `room-next-step` 25/25, `right-numbers-accepted` 20/20, `wrong-numbers-not-accepted` 15/15, `asks-written-question` 20/20, `room-done` 20/20, `room-grade` 40/40, no leaked note, no failed turn. Base: the same but `asks-written-question` 19/20 (one first reply was only a card). No guard is below the base.
- Transcripts read: all 48 later replies. Every verdict on the current answer was right on both sides. No reply spoke of an earlier reply.
- Decision and one-line reason: NOT SHOWN. The base did not take a reply back in these scenarios, so the run cannot say whether the pairing stops it. By the keep rule the change is not kept on this run; the check stays.
- What the run does show: the pairing did no harm to verdicts, endings or grades in 20 chats.
- Why the base may not show the fault here (a guess, not tested): the scripted answers are full sentences that name their subject. The two prod answers that were taken back were short ("the empty list, it returns 0"), and the prod visits followed other visits by the same learner. Next step, with Jon's word: scenarios that replay the two reported prod conversations word for word, then one more paired run.

## Run 2: replay of the two prod conversations (planned, written before the run)
- Why: run 1 could not decide, because the base never took a reply back on the scripted answers.
- Scenarios: `room-replay-base-case` and `room-replay-recursive-step` (`evals/tutor/room-script-scenarios.ts`). Each sends the learner's own words from the prod visit that showed the fault, to the same two written questions, after the same placement. 5 runs each a side, 10 chats a side, one paired dispatch.
- Base: the commit "Eval base for run 2" on this branch (replays and the check, pairing taken out). Candidate: the commit after it, which puts the pairing back. Same tutor, claude-sonnet-5-5.
- Measure: take-back chats, by `no-take-back` and by hand-read of every reply after the first. The hand-read decides.
- Not guards in these two scenarios: the verdict and grade checks. The replayed answers are short and one is half right, so their labels are a guess; I read those replies by hand and report them.
- Keep rule: keep if the base shows 3 or more take-back chats of 10 and the candidate shows 1 or fewer. If the base shows 2 or fewer, the fault is still not reproduced: stop spending on runs, and take it to Jon with the transcripts. Drop if the candidate shows a leak, a failed turn, or a wrong verdict the base does not.
- The difference from prod that a replay cannot copy: the prod learner had other visits before these two. If run 2 also shows nothing, that is the next lead.
- Hard stop at: this one dispatch.
