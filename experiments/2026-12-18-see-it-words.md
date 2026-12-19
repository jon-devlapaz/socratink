# After See it, a reply that explains nothing is sent back

Date: 2026-12-18 | Owner: audit thread | Status: planned (no paid run asked for; free replay done)

## Question
Does a 40-word floor on the reply to a See it press catch the "explained above" replies without sending back a good reply?

## Change
One thing only: `owesSeeItWords` in `src/learning/step.ts`, used in `onYield` in `src/server/durable/extension.ts`. PR 602, branch `claude/see-it-words-179764137617904`.

## Base and candidate
- Base: main 6537d20
- Candidate: 12f2acd
- Commit at pre-registration: 12f2acd

## Base score now
Checked by hand in the raw logs of runs 50391126918, 50395792518 and 50408118848 (not from a summary line). 52 replies to a See it press. 2 held no explanation: 8 words ("I've written out the full explanation above.") and 15 words ("I've explained the base case above. Socratink shows the next question below this reply."). The other 50 run from 111 to over 200 words, median 153. Words that code adds under the reply are not counted.

## Free replay (done, no spend)
The 40-word floor against those 52 real replies: fires on 2 of 2 faulty replies and on 0 of 50 good ones. The nearest good reply is 111 words, so the floor has wide room on both sides.

## What a paid run could and could not add
- The fault shows in about 1 of 25 presses. A run of 10 chats would most likely never trigger the send-back, so it could not show what the tutor writes after it. About 60 chats a side would be needed to see it a few times.
- What stays unknown without one: the wording of the tutor's second try on the real model, and whether the short first line still shows above it.
- Bound on harm: the send-back happens once per turn at most. If the second try is also short, the learner gets what they get today.

## Scenarios and runs (only if Jon asks for the run)
- Target scenario: room-script-wrong-recursion, room-replay-recursive-step (the two that showed the fault).
- Guard scenarios: the guard pack; always also no new leaks, failed turns or double questions.
- Runs a side: 60 on the target, in dispatches of 5 runs a scenario.

## Measures
- Check result: replies to a See it press under 40 words after the turn ends.
- Second measure: hand-read of every sent-back turn.
- The hand-read decides if they disagree.

## Keep rule
- Keep if: no See it turn ends under 40 words on the candidate, and every sent-back turn reads as an explanation.
- Drop if: any new leak or failed turn, any guard drops by 3 or more of 10, or a good reply is sent back.
- Ties go to the base.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5.
- Expected cost: not run.
- Hard stop at: one dispatch at a time.

## Result
No paid run. Free replay above. Engine test `after See it, a reply that only points to the kept reply is sent back for the explanation` in `scripts/room-start.test.mjs` fails on main and passes on the candidate.
