# A room reply with its words and its mark ends there

Date: 2026-12-26 | Owner: one-card thread | Status: planned, waiting for Jon's yes

Follows `2026-12-18-mark-ends-turn.md` on PR 600's branch (not shown, paused). That run counted the wrong thing and had 10 chats.

## Question
Does ending a room turn once the tutor has written its reply and marked it stop replies that print twice, without cutting any reply short?

## Change
One code change in `src/server/durable/extension.ts`. In a room step where Socratink shows what comes next, a round that holds only `mark_reveal` ends the turn when the tutor has already written at least 40 words that do not end on a colon. With fewer words the tutor goes on, as today. No tutor note or prompt changes. PR 600 had no word floor, so it could cut "Not quite. Let me explain."

## Base and candidate
- Base: main.
- Candidate: `claude/project-thread-hd9sv3`.
- Commit at pre-registration: this commit.

## Base score now
Read from saved transcripts on 2026-12-26, no new spend. A doubled reply has a paragraph of 12 words or more that comes again later in the same reply.
- Runs 50383628965, 50391126918 and 50395792518 (2026-12-18): 10 of 179 marked replies. Seven of the 120 chats of the replayed recursive step in run 50395792518 had one.
- Later runs on other scenarios (2026-12-18 to 12-26): 0 of 315. The help scenarios had 0 of 142.
- Live site, eight simulated visitors, 2026-12-26: 3 of 51 replies.
So it is rare and uneven, and these are old commits. The base side of this run gives the score on the same commit.

## Scenarios and runs
- Target scenarios: `room-replay-recursive-step`, `room-script-wrong-recursion`, `room-script-wrong-language-models`, `room-script-help-recursion`, `room-script-help-language-models`. From past runs, 5 runs of each give about 85 to 95 marked replies a side.
- Guards, read from the same chats: verdicts, written question or ending under each reply, grades stored, no take-back, no leak, no failed turn. The guard pack is left out: its chats have no room step, so this code never runs in them.
- Runs a side: 10 a scenario, in two dispatches of 5 (50 chats a side in all).
- First dispatch: all five, 5 runs, both sides. Read before the second. The second runs only if the first meets the keep rule so far.

## Measures
- The behaviour: every marked reply holds its whole explanation, once.
- Good: "Not quite. 'Add up the items' gives a sum, and the question asks for a count. Set the first item aside, count the rest of the list, then add 1."
- Bad, doubled: the good reply, then the same reply again.
- Bad, cut: "Not quite. 'Add up the items' gives a sum, and the question asks for a count. Your answer also names no smaller problem, so let's build one from a small list, step by step, starting with three items."
- Check result: doubled replies, counted by the 12-word rule above. A free engine test already shows the second round cannot happen after 40 words, so this confirms the fix on the real tutor and does not decide it alone.
- Second measure, blind hand-read: every marked reply of both sides, shuffled with the side hidden. Is it cut off, meaning it leaves out the explanation it promised or the verdict on the answer?
- Which measure decides: the hand-read.

## Keep rule
- Keep if: the candidate has no doubled reply of 40 words or more, and no more cut replies than the base, over both dispatches.
- Drop if: any new leak or failed turn, a wrong verdict the base does not make, any guard drops by 3 or more of 10, or the candidate has more cut replies than the base.
- Stop after the first dispatch if the candidate has two or more cut replies and the base has none.
- If the base has no doubled reply either, the run shows no harm and does not show a gain. Then say so, and Jon chooses.
- What it can show: about 180 marked replies with none cut means the true rate is likely under 2 in 100.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (`tutor: claude`).
- Expected cost: $5 to $10 a dispatch, $10 to $20 in all. About 300 turns a dispatch at 2 to 3 cents a turn, from the token counts of runs 50408118848 and 51896769527 and the list price on 2026-12-26. The first run's log does not print cache writes, so this is an estimate.
- Hard stop at: two dispatches.

## Known gaps
- A reply under 40 words, a reply sent back once for a correction, and a chat with no written question to show can still print twice.

## Result
Fill after the run.
