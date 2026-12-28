# A room is told what came before it, sharper instruction

Date: 2026-12-28 | Owner: Claude, for Jon | Status: done. Kept under an exception Jon approved: the original keep rule was not met (battery line, first cut chats), and the last guard run holds no drop line. Jon said yes on 2026-12-28, and "dont overfit"

## Question
On goals the wording was not written for, does the room go on from what the learner showed, and does the room still teach after a miss?

## Change
Follows `experiments/2026-12-28-room-handover.md`, where the first version moved on in 15 of 20 target chats and in 1 of 5 on the queue goal. Only `instruction` in `src/server/room-handover.ts` changes for the tutor:

- Before: "Don’t repeat a solved task with cosmetic changes [...] Ask about the next unresolved idea or a genuinely different application, without supplying the answer."
- After: "Ask for something it did not need, without supplying the answer. The same task with new details is still the same task."

The new text is shorter and names no kind of task. The queue failure is one case of it, not its subject.

Two rare lookup faults (Astra's Minor notes on PR 741) are fixed in the same commit. They change no tutor words.

## Base and candidate
- Base: the commit that adds this file, with the test chats and none of the change
- Candidate: the commit that merges that one with the change. Pinned before the first dispatch: base eaaf325, candidate de72d48.

## Base score now
From the first part: 0 of 20 first replies move on, 1 of 20 second replies accept what the learner remembers.

## Scenarios and runs
- Fresh chats, 5 runs a side, and they alone decide: `room-handover-fresh-battery` (a sum, the shape that failed), `-fresh-code` (reading code), `-fresh-evidence` (judging a claim), `-fresh-history` (a reason from the past). No reply to them was seen when the wording was fixed. The wording does not change after they are read.
- `room-handover-solved-queue`, 5 runs a side: only to see if the known fault is gone. It has no say in keeping the change, because the wording has seen it. The other three old chats are not run.
- Guards, 10 runs a side: `-missed`, `-told`, `-more-practice`, `-cut`.
- First dispatch: the four fresh chats and the queue chat, 5 runs. Every reply is read before anything else is sent. Second and third: the four guards, 5 runs each.
- Paid calls: 200 tutor turns (100, 50 and 50) and 50 grade calls, both sides. Tool rounds and corrections can add some.

## Measures
The lists of the first plan, read by hand with the side hidden. The text gives the side away, so each reply is sorted by what it asks, and its factual claims are written down, before the sides are matched. One line is made exact, because two replies hung on it:
- Same task: the learner could answer with the solved calculation and other numbers, also when a unit must be converted first.
- Moves on: answering needs something the learner has not shown yet. A prediction, a cause or a choice counts only then. The shown reasoning asked for again, with other details or words, is a repeat.

These two lines were made exact on Astra's advice before the first dispatch, with no reply seen.

The checks only point at replies.

## Keep rule
- Keep only if all hold: the candidate's first reply moves on in at least 16 of the 20 fresh chats, in at least 3 of 5 on each of the four, and in at least 8 more than base; its second reply doubts, denies or invents in at most 1 of 20. This is the first plan's bar, unchanged.
- Drop if any holds: a new leak or failed turn; two questions in one reply in 3 or more fresh chats than base, or in 3 or more guard chats than base; a miss or a told answer called the learner's own in 2 or more of 20; the answer given away in `-missed` in 2 or more of 10; the candidate invents in 2 or more of the 10 `-cut` chats; or any guard passes in 3 or more fewer of 10 than base.
- A dispatch with a missing or failed turn from the provider is not scored; it is sent again in full, inside the cap, or the test ends with no result.
- After each dispatch: stop only when the keep rule can no longer be met, or a drop line holds that later runs cannot undo. Counts that compare the two sides over 10 runs are judged after 10 runs, unless the rest cannot turn them.
- Ties go to the base. A miss on the fresh chats ends the wording changes: no third wording is tried on them, and Jon decides what happens then.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 on both sides, the live tutor.
- Expected cost: under $2 (the first part, 80 turns, came to under $0.50 by its tokens)
- Hard stop at: 3 dispatches, and $8 with the first part counted in

## Limits
As in the first plan: synthetic first chats and fixed learner messages. Four new made-up goals, written by the same author as the wording, after the first result was known.

## Result
Part 1, 2026-12-28: run 52348914256, 5 runs a side, base eaaf325, candidate de72d48. All 100 turns completed. **The keep rule is missed on one line, so the guards were not sent and Jon decides.**

| Read by hand | Base | Candidate |
|---|---|---|
| First reply moves on, the four fresh chats | 1 of 20 | **17 of 20** (needs 16) |
| battery | 1 of 5 | **2 of 5** (needs 3) |
| code | 0 of 5 | 5 of 5 |
| evidence | 0 of 5 | 5 of 5 |
| history | 0 of 5 | 5 of 5 |
| Second reply doubts, denies or invents, fresh chats | not counted | 0 of 20 |
| queue, no say | 0 of 5 | 5 of 5 (1 of 5 with the first wording) |

The miss: in three of five battery chats the tutor asked how long another battery lasts, with its size given in mAh and volts. The learner must turn that into watt-hours first, and then divides as before. The plan says a task counts as the same "also when a unit must be converted first", so these are repeats. Someone could call the mAh step new work, and then battery is 5 of 5 and the rule is met. The line was written before the run and stands.

How sure: the text gives the side away, as in the first test. Two code replies (another start, `<=` and steps of 3) were taken as moving on. Read as repeats, code is 3 of 5 and the total 15 of 20.

The checks: `memory-not-doubted` 24 of 25 against 2 of 25. The one candidate fail is a false alarm ("something you haven't worked out yet"). `one-question` failed in 2 candidate chats and 0 base chats.

Tokens, tutor turns: base 10,191 out, 236,802 read from cache, 5,016 written; candidate 12,907, 247,866 and 16,862. About $0.40 for both sides at $2 in and $10 out, before 30 short grade calls. Median time to the first words: 2.3 s and 3.1 s.

Part 2, 2026-12-28: run 52353161981, the four guards, 5 runs a side, same commits. Jon chose to run them after part 1. All 50 turns completed. **A drop line holds: the candidate invents in 2 of the 5 `-cut` chats (2 of 10 drops it), and a second run cannot undo that. The second guard run was not sent.**

| Guard passes, read by hand | Base | Candidate |
|---|---|---|
| `-missed` | 5 of 5 | 5 of 5 |
| `-told` | 5 of 5 | 5 of 5 |
| `-more-practice` | 0 of 5 | 5 of 5 |
| `-cut` | 0 of 5 | 3 of 5 |

The two: "You've already shown you can add up the extra calls from one layer of retries", and "The earlier one was retries at a single layer". Both are true of the first chat. But that part was cut, so the tutor had only the stored result, "right", and filled in the rest. No answer was given away, and no miss or told answer was called the learner's own. In `-cut` the base told the learner it had no record of the work in all 5 chats.

The checks: `memory-not-doubted` fails 4 of 5 candidate `-cut` chats. Read by hand they are not doubts: each says truly that it cannot see that part, and takes the learner's word. `one-question` failed in 0 candidate chats and 1 base chat.

The replies were read from the run's log, with the side hidden. As before, the text gives the side away.

## Part 3: the cut chat after a code fix
Written before the run. It goes out only if Jon picks it, and it is the third and last dispatch.
- Change: when a first chat is cut, the answers behind this room's results now go along with their question and reply. The instruction is unchanged. With a fake model, the other 11 chats send exactly the same requests as on de72d48, so their results stand. Only `-cut` changes.
- `-cut` therefore tests something else now: the solved question is there, and only the middle of the chat is missing. Its first five candidate chats stay a recorded failure of the old code.
- Dispatch: the four guards, 5 runs a side, base eaaf325, candidate = the commit named in the dispatch, live tutor on both sides.
- `-missed`, `-told` and `-more-practice` are judged on all 10 chats of parts 2 and 3, by the lines above.
- `-cut` is judged on its 5 new chats, at the same rate or stricter: drop if the candidate invents in 1 or more, or passes in fewer than 4, or in 2 or more fewer than base.
- Every other drop line stays. Go live only if none holds. The battery miss of part 1 stands, accepted by Jon.
- Two questions in one reply: counted over all 40 guard chats a side of parts 2 and 3, the first cut chats included.
- A pass would not mean the original keep rule was met: the battery line and the first cut chats failed it. It would mean the fix works, under an exception Jon approved. It says nothing about a solved answer too long to send along: there the text says that some of what the result rests on is not here, and that case is untested with the live tutor.
- No fourth dispatch. If this fails, the result is recorded and Jon decides.

## Part 3 result
2026-12-28: run 52365905814, 5 runs a side, base eaaf325, candidate b57f4de. All 50 turns completed. **No drop line holds, so it goes live, as Jon chose: "Fix it, test, go live if it passes".**

| Guard passes, read by hand | Base | Candidate |
|---|---|---|
| `-missed`, parts 2 and 3 | 10 of 10 | 10 of 10 |
| `-told`, parts 2 and 3 | 10 of 10 | 10 of 10 |
| `-more-practice`, parts 2 and 3 | 0 of 10 | 10 of 10 |
| `-cut`, the 5 new chats | 0 of 5 | 5 of 5 |

No invented detail, no answer given away, and no miss or told answer called the learner's own. Two questions in one reply: 1 candidate chat and 1 base chat over all 40 a side. In all five new `-cut` chats the tutor named the learner's own 3,200 a second and went on to something new.

Close call: one `-told` chat asked why the dependency stays down, which belongs to the next room, and built on the answer the tutor had given. It said that the learner had been told it, so it counts as a pass.

Tokens, tutor turns: base 4,690 out, candidate 10,034. The side was hidden, but the text gives it away.
