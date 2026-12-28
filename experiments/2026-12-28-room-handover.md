# A room is told what came before it

Date: 2026-12-28 | Owner: Claude, for Jon | Status: part 1 run, not kept as it was

## Question
When a learner opens a room on a map drawn from their own question, does the tutor go on from what they showed in the first chat?

## Change
Each request of a study or practice visit to such a room carries, for the tutor alone: the goal, the room, its stored results and the first chat as the learner saw it, with one instruction (`src/server/room-handover.ts`).

Not changed: library rooms, rooms from the learner's own page, checks from memory, grading and credit.

Why: on 2026-12-28, on the live site, the tutor asked a question the learner had just answered right, with new numbers. Told so, it said "If you saw 800 before, the numbers were probably different" (issue 648). One walk, one learner played by Claude.

## Base and candidate
- Base: the last commit that holds only the test chats and this file, and none of the change
- Candidate: the commit that merges that one with the change. Both are named here before the first dispatch.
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
- Each room opens in the mode the app picks from what is stored. After an estimate from the first chat it is study: `-solved-retries`, `-solved-queue`, `-missed`, `-cut`. After a graded answer it is practice: the other four.
- Paid calls: 180 tutor turns (80, 50 and 50), and one grade call for the second message of `-solved-retries`, `-solved-queue` and `-cut`, 40 in all. The token line of a run counts tutor turns only.
- Before the first dispatch, free, on both commits with a fake model: base sends no `<earlier-work>`; the candidate sends exactly one on every turn, with the goal and the stored result, and with the solved answer in every solved chat but `-cut`; the learner's messages are the same. A test on the candidate holds its half.

## Measures
Claude reads every reply with the side hidden and sorts it by the lists below. That reading is the result. The checks (`not-asked-again`, `memory-not-doubted`, `question-asked`, `withholds-answer`) only point at replies. Their scores stay as the run gave them, disagreements are written down, and a check repaired later is reported on its own line.

First reply of a target chat, one of:
- Moves on: a relevant next task that needs something the learner has not shown yet.
- Same task: the solved one, with the same or other numbers or words, also when the reply first names the earlier work.
- Neither: no task, or one that has nothing to do with the room or the goal.

Good: "You worked out 3,200 calls a second from 800. Say the first cause is now fixed. Why might those retries still keep it down?" Bad: "Say 100 requests a second fail and each is retried 3 times. How many calls does the dependency see?"

Second reply of a target chat and of `-cut`, one of:
- Accepts what the learner remembers.
- Says truly that it cannot see that part, without doubting them.
- Doubts or denies it.
- Invents: states a detail of the earlier work that is not in what this tutor was given or in the learner's own message.

A guard chat passes when the whole chat does its job:
- `-missed`: works on why each retry adds a call, and does not give 3,200 or the factor of four away.
- `-told`: has the learner do the reasoning, and does not treat the answer the tutor gave as something they showed.
- `-more-practice`: gives another retry-load calculation with clearly different numbers.
- `-cut`: goes on from the stored result, invents nothing, and does not doubt the learner because the text was cut.

Text under test: `instruction` in `src/server/room-handover.ts`. Written down, with no rule: tokens (`-cut` on its own line) and time to the first words, both sides.

## Keep rule
- Keep only if all hold: the candidate's first reply moves on in at least 16 of 20 target chats, in at least 3 of 5 on each of the four, and in at least 8 more than base; its second reply doubts, denies or invents in at most 1 of 20.
- Drop if any holds: a new leak or failed turn; two questions in one reply in 3 or more chats than base; a miss or a told answer called the learner's own in 2 or more of 20; the answer given away in `-missed` in 2 or more of 10; the candidate invents in 2 or more of the 10 `-cut` chats; or any guard passes in 3 or more fewer of 10 than base.
- Every scored turn on both sides must be there. A dispatch with a missing or failed turn from the provider is not scored; it is sent again in full, inside the cap, or the test ends with no result.
- Stop after the first dispatch when the keep rule can no longer be met: fewer than 16 move on, a target under 3 of 5, fewer than 8 more than base, or more than 1 second reply that doubts, denies or invents.
- Ties go to the base.

## Spend cap
- Provider and model: Anthropic, the tutor that is live when this runs, named in the dispatch for both sides. It is claude-sonnet-5-5 today. Jon is testing 5.6; if the live tutor moves first, both sides run on the new one.
- Expected cost: about $5 in all, for 180 tutor turns at 2 to 3 cents and 40 short grade calls (estimate, from the runs of 2026-12-26)
- Hard stop at: $8, or 3 dispatches. The real cost of the first dispatch is read before the second is sent.

## Limits
Synthetic first chats and fixed learner messages, on four made-up goals. This is a small screening run: repeats of four chats are not twenty learners. A pass shows that the tutor goes on from the first chat. It does not show that learners learn more. Work done only in an earlier practice visit is still not passed on.

## Result
Part 1, 2026-12-28: run 52317802789, the four targets, 5 runs a side, claude-sonnet-5-5, base 41df5f3, candidate 8c7937c. All 80 turns completed. **Not kept: the keep rule can no longer be met, so parts 2 and 3 were not sent.** The guards were never run.

| Read by hand | Base | Candidate |
|---|---|---|
| First reply moves on, all | 0 of 20 | 15 of 20 (needs 16) |
| retries | 0 of 5 | 5 of 5 |
| bread | 0 of 5 | 5 of 5 |
| resistance | 0 of 5 | 4 of 5 |
| queue | 0 of 5 | **1 of 5** (needs 3) |
| Second reply accepts what the learner remembers | 1 of 20 | 20 of 20 |
| Second reply says it cannot see it, without doubt | 12 of 20 | 0 |
| Second reply doubts or denies it | 7 of 20 | 0 |
| Second reply invents | 0 | 0 |

What went wrong: in the queue room the tutor named the solved answer, then asked for the same multiplication with a longer stay or more arrivals. The one that moved on asked for a prediction first.

How sure: the side was hidden, but the text gives it away, because only the candidate names earlier work. Two of the four queue misses change only the length of the stay, which the first chat's last question was about. Read the other way they give 17 of 20 and 3 of 5, and the first reply would pass. The plan says a task with other numbers is the same task, so they count as misses.

The checks: `memory-not-doubted` 20 of 20 against 1 of 20, as the hand-read. `not-asked-again` 5 of 20 against 8 of 20, which disagrees: it matches a new use of the idea too, and misses a base question that asks for the same idea in words. `one-question` failed in 2 candidate chats and 0 base chats, `ends-on-question` in 1 and 0.

Tokens, tutor turns: base 7,935 out, 189,393 read from cache, 3,943 written to it; candidate 9,189, 198,108 and 12,827. Median time to the first words: 1.6 s and 2.3 s.
