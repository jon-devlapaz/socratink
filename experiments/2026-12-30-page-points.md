# An answer key made of points, against one quote

Date: 2026-12-30 | Owner: Jon | Status: built, not run, waits for Jon's yes

## Question
In a room from the learner's own page, does a key made of one to four points stop fair answers being marked down, without letting wrong ones through?

## Why
The key today is one quote from the page. It can hold more than the goal asks, or less, and a fair answer got "half right" for something nobody asked. Asking for a better quote changed almost nothing (`2026-12-30-page-key.md`, dropped).

## Base and candidate
Both use the app's own marker (`gradeAnswer`, Sonnet 5.5 at low) on the same answers. Only the key differs. The learner sees the question alone, as in a later check or a reopened room. In the first room the tutor has often explained something above the question, and the marker sees that too; this test does not cover it.
- `quote`: the quote today's prompt gave that goal in run 52701563837.
- `points`: `pointsPrompt` in `evals/tutor/page-points.ts`, one call on the page and the question. Code checks that every supporting quote is on the page, and asks once more if not.
- `checked`: the points Jon says a right answer needs, for the 10 goals he looks at. It tells a bad key from a bad marker. It decides nothing.

## Material
- 20 goals from that run (`evals/tutor/page-points.json`): the first goal shown for each of the ten documents, then the next with a different idea. One document has only one, so the first document in the list with a third idea gives it.
- Five answers a goal, 100 in all, written by Claude before any points existed: a shortest right one (`min`), a right one by another route (`other`), a right one with an unrelated slip or a corrected start (`slip`), one with something needed left out (`gap`), right words with a wrong conclusion (`twist`). What each was meant to be is not used as its true mark.
- The fault this began with, on an invented page (`ownCase`). No words of a learner's are here.

## True marks
Set before the run. A fresh reader who knows neither this plan nor the keys marks every answer right, half, not or unclear against the goal's words, with a reason for each. Six obvious answers are mixed in; missing one voids the read. Jon settles, without seeing the versions, the answers that would change the verdict and a few where all agree.

## Keep rule
In code: `pointsVerdict`. The first mark counts, as in the app. A skip, a failed mark, one slower than the app's 15 seconds and a refused goal each count as a right answer marked down. An unclear answer counts, in every rule, the way that is worst for the points. Keep if all hold:
- it fixes at least 4 more unfair marks than it adds, and still does on the answers where both versions gave a mark;
- it is still fairer with any one document left out;
- it lets no more answers through that are not right, and no more that are plainly wrong, over all answers and over those both versions marked; and no more in any of the 3 runs;
- at most 2 more wrong answers are called half right, and at most 2 more half-right ones are called wrong or left unmarked;
- no more right answers are marked down in any of the 3 runs;
- it refuses or fails on at most 2 of the 20 goals;
- it marks the original case right in all 3 runs. If the quote marks that case right too, it proves nothing, and the result says so.

Otherwise the result is "not shown". It never means the two are as good as each other.

The code's keep is provisional. It stands once these are done and written here: Jon's points for his 10 goals are in as `checked`; Jon has settled the answers that would change the verdict; and a reader has checked each key for a point nobody asked for, a needed point that is missing, and quotes that don't back their point.

Also printed: the full table of true and given marks, refused goals and failed key calls apart, the slowest key and mark, and 5 keys written 3 times to read by eye.

## Limits
Claude wrote the answers and the prompt under test. All ten documents are academic. Suggested goals only: a goal the learner types gets its quote from another prompt. 100 answers show a large gain, not a small one. Nothing here is about learning.

## Next, not in this run
One short yes/no call a point, then Jev, on these same keys and true marks, if there are marks left to fix. Own plan, own yes.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 at low effort, through `pnpm eval:tutor:ci`.
- Expected cost: about $3 (31 page reads, about 700 short marks).
- Hard stop at: $6.

## Result
Fill after the run.
