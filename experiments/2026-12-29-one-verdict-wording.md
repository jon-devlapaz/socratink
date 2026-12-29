# One verdict at a check, second wording

Date: 2026-12-29 | Owner: thread "Build one coherent learning loop" | Status: planned. Jon chose "Fix the wording, test once more" on 2026-12-29.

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
Fill after the run.
