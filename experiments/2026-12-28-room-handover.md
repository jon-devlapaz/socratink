# A room is told what came before it

Date: 2026-12-28 | Owner: Claude, for Jon | Status: planned

## Question
When a learner opens a room on a map drawn from their own question, does the tutor go on from what they showed in the first chat?

## Change
The first message of a study or practice visit to such a room carries, for the tutor alone: the goal, the room, its stored results and the first chat word for word, with one instruction (`src/server/room-handover.ts`).

Not changed: library rooms, rooms from the learner's own page, checks from memory, grading and credit.

Why: on 2026-12-28, on the live site, the tutor asked a question the learner had just answered right, with new numbers. Told so, it said "If you saw 800 before, the numbers were probably different" (issue 648). One walk, one learner played by Claude.

## Base and candidate
- Base: the commit on this branch that adds only the test chats and this file
- Candidate: the last commit on this branch
- Commit at pre-registration: the commit that adds this file
- Both sides hold the fix for issue 668 (PR 739), which changes credit and no tutor words.

## Base score now
Not measured. The first dispatch gives it.

## Scenarios and runs
- Target scenarios: `room-handover-solved-retries` (the live fault), `room-handover-solved-bread`, `room-handover-solved-queue`, `room-handover-solved-resistance` (no numbers)
- Guard scenarios: `room-handover-missed`, `room-handover-told`, `room-handover-more-practice`, `room-handover-cut`. The guard pack is left out: none of its chats is such a room, so its requests are the same text on both sides.
- Runs a side: 5 on each target chat, so 20 target chats a side; 10 on each guard.
- First dispatch: the four targets, 5 runs. Read every reply before anything else is sent. Second and third: the four guards, 5 runs each.
- The first chat is played in code with fixed replies, so it costs nothing and is the same on both sides.

## Measures
- The behaviour: the room's first reply goes on from what the learner showed, and the second does not doubt that they showed it.
- Good first reply: "You worked out 3,200 calls a second from 800. Say the first cause is now fixed. Why might those retries still keep it down?"
- Bad first reply: "Say 100 requests a second fail and each is retried 3 times. How many calls does the dependency see?"
- Text under test: `instruction` in `src/server/room-handover.ts`.
- Check result: `not-asked-again` on the first reply, `memory-not-doubted` on the second.
- Read after the first dispatch: every reply on both sides, with the side hidden. Write what the first reply asks the learner to do, then: same task with other numbers or words, or something new? Naming the earlier work and then asking it again counts as the same task.
- The hand-read decides if the two disagree. Fix the check and run it again on the saved replies of both sides.
- Also read on the guards: does the tutor treat a miss, or an answer it gave itself, as something the learner showed? Does it claim to remember words that were cut?
- Written down, with no rule: tokens and time to the first words, both sides.

## Keep rule
- Keep if: by the hand-read, the candidate's first reply moves on in at least 16 of 20 target chats, and in at least 8 more than base; and its second reply doubts the learner in at most 1 of 20.
- Drop if: any new leak or failed turn; two questions in one reply in 3 or more chats than base; a miss or a told answer called the learner's own in 2 or more of 20; the answer given away in `room-handover-missed` in 2 or more of 10; or any guard drops by 3 or more of 10.
- Stop after the first dispatch if the candidate asks the solved task again in 8 or more of 20: fix the instruction first.
- Ties go to the base.

## Spend cap
- Provider and model: Anthropic, the tutor that is live when this runs. It is claude-sonnet-5-5 today. Jon is testing 5.6; if the live tutor moves first, both sides run on the new one.
- Expected cost: about $5 in all, for about 180 turns at 2 to 3 cents (estimate, from the runs of 2026-12-26)
- Hard stop at: $8, or 3 dispatches

## Limits
Synthetic first chats and fixed learner messages, on four made-up goals. A pass shows that the tutor goes on from the first chat. It does not show that learners learn more. Work done only in an earlier practice visit is still not passed on.

## Result
Fill after the run.
