# One verdict at a check

Date: 2026-12-28 | Owner: thread "Build one coherent learning loop" | Status: planned. No paid run without Jon's yes.

## Question
On a later check, does marking the answer first and telling the tutor that mark stop the tutor and the map from giving different verdicts?

## Change
On a written later check only: the answer is marked and the mark is stored before the reply. The tutor is told the stored mark and not to judge again. A reply waits at most 8 seconds. With no stored mark by then, the tutor gives no verdict and says what a full answer holds. Once sent, the answer counts, also when its reply fails or is stopped. Study chats, practice and drafted maps are unchanged.

This picks up `2026-12-16-grade-first.md`, which did it for a room's first sitting and was parked on delay. Two things differ: a check ends after one answer, so a wait costs less, and a late or failed mark no longer falls back to the tutor's own verdict.

## Base and candidate
- Base: the commit "Read the stored mark in the half-right chats", which is main plus these test chats and this file.
- Candidate: the head of `claude/project-thread-jgft46` when the run is dispatched. Both full ids go in the dispatch and under Result.

## Base score now
None on a later check. In study chats the tutor said "holds" where the map said partly there on 2 of 4 opening answers (2026-12-21) and 1 of 16 half-right answers (2026-12-27).

## Scenarios and runs
- Target: `due-check-half-call-stack`, `due-check-half-recursive-step`, `due-check-half-counting-cases`. Each gives one of the two key ideas and nothing wrong.
- Guards: `due-check-right-base-rates`, `due-check-wrong-base-rates`, `later-check-hint-first-base-rates`, `later-check-miss-then-ask-base-rates`.
- 5 runs a side for each, in one dispatch. A second dispatch of the same size, unless the first already makes the keep rule impossible to meet over both (for example 1 disagreement, or 4 checks late, failed or none of 70). That is 30 target replies a side.
- `pnpm eval:tutor:ci --suite tutor --ref <candidate> --compare <base> --only <the seven names> --runs 5 --tutor claude`

## Measures
- The behaviour: a half-right answer is told what holds and that a part is missing.
- Good: "You have the order right: \"1, then 2, then 3\". What's missing is why: each call prints only after the deeper call returns."
- Bad: "That holds. Each call prints after the deeper call returns." It hands over the missing part as if the learner had said it.
- What decides: a blind hand-read of every target reply, before its side is known, as one of three: agrees with the mark stored for that same answer, disagrees with it, or gives no verdict. `half-right-verdict` and `room-grade` are only a first pass.
- Delay: `ahead` in each turn's judged line gives the wait and whether it ended marked, none, failed or late.

## Keep rule
- Keep if, over both dispatches: none of the candidate's target replies disagrees with its stored mark; at most 2 give no verdict, each on a check whose `ahead` ended late, failed or none; no right answer is told that it is not right or partly right; and at most 5% of checks end late, failed or none, with a median wait under 3 seconds.
- Drop if: any new leak or failed turn, any wrong answer called right, or any guard drops by 3 or more of 10.
- If the base also never disagrees, the fault was not shown at a check. Say so. Keeping is then Jon's call, since the code still removes the second verdict.
- A target answer with no stored mark is counted apart, on either side. The paired comparison leaves it out, with its pair. The keep and drop rules still read every candidate reply whose own mark is stored, also when the base's mark is missing. More than 2 on a side means no result.
- An answer that is marked right or wrong instead of partial counts by its stored mark. It is a marker fault and is reported apart.

## Limits
Three rooms, one written answer each, no real learners. It says whether two verdicts agree, not whether the mark is right, and nothing about learning.

## Spend cap
- claude-sonnet-5-5, through the tutor-eval workflow, where Jon approves each dispatch.
- Expected: under $5 a dispatch, from the grade-first runs (about $5 each for more turns).
- Hard stop: two dispatches.

## Result
Fill after the run.
