# An answer key made of points, against one quote

Date: 2026-12-30 | Owner: Jon | Status: run on 12-30, points not shown to be better, not kept

The runner and its tests were removed once this was decided. They are in git at 016577d76.

## Question
In a room from the learner's own page, does a key made of one to four points stop fair answers being marked down, without letting wrong ones through?

## Why
The key today is one quote from the page. It can hold more than the goal asks, or less, and a fair answer got "half right" for something nobody asked. Asking for a better quote changed almost nothing (`2026-12-30-page-key.md`, dropped).

## Base and candidate
Both use the app's own marker (`gradeAnswer`, Sonnet 5.5 at low) on the same answers. Only the key differs. The learner sees the question alone, as in a later check or a reopened room. In the first room the tutor has often explained something above the question, and the marker sees that too; this test does not cover it.
- `quote`: the quote today's prompt gave that goal in run 52701563837.
- `points`: `pointsPrompt` in `page-points.ts`, one call on the page and the question. Code checks that every supporting quote is on the page, and asks once more if not.
- `checked`: the points a right answer needs, for 10 of the goals, written by another model (gpt-6.3-astra) because Jon asked for that instead of picking them himself. It read each whole document and saw no answers, marks or other keys; its words are used as written. A first try was thrown out because it only skimmed the documents, before any mark was made with it. It tells a bad key from a bad marker. It decides nothing.

## Material
- 20 goals from that run (`evals/tutor/page-points.json`): the first goal shown for each of the ten documents, then the next with a different idea. One document has only one, so the first document in the list with a third idea gives it.
- Five answers a goal, 100 in all, written by Claude before any points existed: a shortest right one (`min`), a right one by another route (`other`), a right one with an unrelated slip or a corrected start (`slip`), one with something needed left out (`gap`), right words with a wrong conclusion (`twist`). What each was meant to be is not used as its true mark.
- The fault this began with, on an invented page (`ownCase`). No words of a learner's are here.

## True marks
Set before the run. A fresh reader who knows neither this plan nor the keys marks every answer right, half, not or unclear against the goal's words, with a reason for each. Six obvious answers are mixed in; missing one voids the read. Done on 12-30 by gpt-6.3-astra (`2026-12-30-page-points/marks.json`): it found all six, and called 59 answers right, 12 half, 28 not and 1 unclear. Jon settles, without seeing the versions, the answers that would change the verdict and a few where all agree.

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

The code's keep is provisional. It stands once these are done and written here: Jon has settled the answers that would change the verdict; and a reader has checked each key for a point nobody asked for, a needed point that is missing, and quotes that don't back their point.

Also printed: the full table of true and given marks, refused goals and failed key calls apart, the slowest key and mark, and 5 keys written 3 times to read by eye.

## Limits
Claude wrote the answers and the prompt under test. All ten documents are academic. Suggested goals only: a goal the learner types gets its quote from another prompt. 100 answers show a large gain, not a small one. Nothing here is about learning. With 12 half-right answers, the room for 2 more called wrong is one in six. The same model, in separate sessions, set the true marks and wrote the `checked` keys, and Jon has not checked those keys.

## Next, not in this run
One short yes/no call a point, then Jev, on these same keys and true marks, if there are marks left to fix. Own plan, own yes.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 at low effort, through `pnpm eval:tutor:ci`.
- Expected cost: about $3 (31 page reads, about 800 short marks).
- Hard stop at: $6.

## Result
Run 52768351446 on 016577d76, 12-30, at most $2.75. Verdict from `pointsVerdict`: **not shown** (gain -12, lowest with one document out -13). Points are not kept, so the hand checks for a keep were not needed.

First marks of the 59 answers the blind reader called right (13 goals: those where the points were written):

| Key | Marked down, all | Marked down, the 13 goals | Half or wrong answers passed |
|---|---|---|---|
| `quote` | 27 of 59 | 14 of 39 | 2 |
| `points` | 19 of 39, and 20 never marked | 19 of 39 | 0 |
| `checked` (10 goals) | 13 of 29, and 1 never marked | | 0 |

- 7 of 20 keys failed, each twice, on the limit of 200 characters a point. That limit was ours, so this run understates the points on those goals. On the other 13 they were no fairer: they often asked for more than the goal does (g2, g11, g16).
- The case this began with: the quote marked it down in 3 of 3 runs, the points marked it right in 3 of 3.
- 13 of the quote's 27 are right answers with an unrelated wrong detail (`slip`). The blind reader was told to ignore those, and the marker is told nothing about them. Whether that is unfair is Jon's rule to set. Without them it is 14 of 41.
- With keys from another model, the same marker still marked down 13 of 29. So the key is not the whole fault.
- A guess, not tested: the marker's instructions never say what `correct` and `partial` mean (`graderPrompt` in `src/learning/skill-map-grader.ts`).

Next: Jev beside today's marker with the rule written down, on new answers, because these have now been read. Own plan.
