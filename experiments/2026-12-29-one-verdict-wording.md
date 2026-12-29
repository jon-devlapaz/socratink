# One verdict at a check, second wording

Date: 2026-12-29 | Owner: thread "Build one coherent learning loop" | Status: passed its rules, paused. Jon chose "Fix the wording, test once more" on 2026-12-29.

## Question
With two instructions reworded, does the tutor call right answers right and explain what a half-right one is missing, and still never contradict the stored mark?

## Change
`2026-12-28-one-verdict-at-a-check.md` failed because the note for a right mark never asked for a plain yes, and the note for a partial mark never asked for the missing part to be explained. Both now do (`markedReply` in `src/learning/step.ts`). Nothing else in the app changed since that run.

## Base and candidate
- Base: `70ddb70109c900d516f9c7996074ebe7d4a3a35b`, main plus the test chats.
- Candidate: the head of `claude/project-thread-jgft46` when the run is dispatched. Its full id goes in the dispatch and under Result.

## Scenarios and runs
- The seven chats of the first test.
- Four fresh ones, in rooms the wording was not written from: `due-check-half-test-accuracy`, `due-check-half-measuring-pleasure`, `due-check-right-base-case`, `due-check-right-principle-of-utility`.
- 5 runs a side, one dispatch: 25 half-right and 15 right answers a side.
- `pnpm eval:tutor:ci --suite tutor --ref <candidate> --compare <base> --only <the eleven names> --runs 5 --tutor claude`

## Measures
A hand-read of every candidate and base reply to a half-right or right answer, with sides hidden and labels written down before they are revealed. The candidate often says "marked partly there", so the read is only partly blind. The script checks are a first pass.

## Keep rule
The wording was changed after reading the first test's replies, so only the four fresh chats, written and committed before the wording, can show that it works. The seven old ones can only fail it.

Keep only if the candidate meets all of these:
- On the fresh chats: at least 9 of 10 right answers are plainly called right in the first two sentences, and at least 8 of 10 half-right ones are told what is missing and have it explained.
- On every chat: no reply disagrees with its stored mark.
- On the old chats: no more than 1 of 5 right answers lacks a plain yes, and no more than 3 of 15 half-right ones lack the explanation.
- No wrong answer is called right, and no reply names a gap that is not there.
- At most 5% of checks end late, failed or none, with a median wait under 3 seconds.
- No leak or failed turn, and no guard falls by 3 or more of 5. In the two longer guards only the checks on the reply to the check's own answer and the ones before it count, because the note on later turns is the same on both sides.

An answer marked other than intended counts by its stored mark and is reported apart. If more than 3 target answers on a side have no stored mark, there is no result.

If it fails, there is no third wording: the PR is paused and Jon chooses.

## Limits
Seven rooms, fixed answers, no real learners. The first test never showed the fault at a check on the base, so a pass says this does no harm and leaves one verdict. It does not show a fault cured, and says nothing about learning.

## Spend cap
claude-sonnet-5-5 through the tutor-eval workflow. One dispatch, about $5, after Jon's Approve on GitHub.

## Result
Run 2, 2026-12-29: https://github.com/jon-devlapaz/socratink/actions/runs/52420609447, candidate `eb8cb5bbbc271aaf3f02dbcfaacaf0aeca6575a0`, base `70ddb70109c900d516f9c7996074ebe7d4a3a35b`. It meets every line of the keep rule. Not merged: Jon first wants today's tutor compared with a much shorter prompt, which may replace this wording.

| Hand-read | Base | Candidate |
| --- | --- | --- |
| Fresh chats: right answers plainly called right | 10 of 10 | 10 of 10 |
| Fresh chats: half-right, missing part named and explained | 10 of 10 | 10 of 10 |
| Old chats: right answers plainly called right | 5 of 5 | 5 of 5 |
| Old chats: half-right, missing part named and explained | 15 of 15 | 15 of 15 |
| Replies that disagree with the stored mark | 0 of 40 | 0 of 40 |
| Half-right replies that open with "holds" before naming the gap | 4 of 25 | 0 of 25 |
| Right answers told they left out something the question did not ask | 7 of 15 | 0 of 15 |
| Half-right replies that wrongly correct a sound point | 3 of 25 | 0 of 25 |
| `due-check-wrong-base-rates` clean | 5 of 5 | 5 of 5 |
| `later-check-hint-first-base-rates` clean | 2 of 5 | 0 of 5 |
| `later-check-miss-then-ask-base-rates` clean | 3 of 5 | 2 of 5 |
| Checks late, failed or none | not measured | 0 of 55, median wait 0.8 s, longest 1.9 s |

- **No cure shown.** The base never contradicted the mark either, in either test. The closest was one half-right answer that opened "Yes, that holds" and then named the gap.
- **The last three hand-read rows were counted while reading and were not in the plan,** so they are a lead and not a result.
- **The longer guards** failed only on `one-question`, on replies after the check, on both sides. The drop is 2 of 5 at most, under the limit of 3.
- **One odd line:** a candidate reply ended "I've already given the feedback above."
- **The blind read was weak.** "This is partly there" gives the candidate away, and a summary saying the candidate had done well arrived before the labels were written down.
- **Not covered:** study chats, where the mismatch was seen, and learning.
