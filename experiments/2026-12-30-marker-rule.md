# A marker with a written rule, and Jev, against today's marker

Date: 2026-12-30 | Owner: Jon | Status: done. `jev` better, `rule` not shown

## Question
On answers to a goal from the learner's own page, does a marker that is told what right and half right mean, or Jev asked the same thing, mark fewer fair answers down than today's marker, without letting wrong ones through?

## Why
Today's marker marked down 27 of 59 answers a blind reader called right (`2026-12-30-page-points.md`). A key by another model did not cure it (13 of 29). The marker's instructions never say what `correct` and `partial` mean. The rule changes several things at once (what the grades mean, what the quote is for, how a slip counts), so this tests the whole wording, not one cause.

## Markers
All see the same question, answer and quote from the page, which is what a page room marks by today. Code: `marker-rule.ts`.
- `today`: `gradeAnswer` as it is, Sonnet 5.5 at low.
- `rule`: the same call with two sentences of its prompt replaced (`swaps`). The quote is evidence, not a checklist. Wrong, correct and partial are each defined. A mistake about something the question does not ask never changes the result.
- `jev`: jev-1.16.0, two yes/no questions under the same rule: does the answer fully and correctly answer the question, and does it establish at least one required part. Code: right when the first reaches its cut, else half when the second does, else wrong.

The sentence on mistakes is Jon's choice (12-30: "Yes, right, and mention the slip"). Had he wanted a slip to cost full credit, the rule, the sheet and both readings would have changed.

The marker says nothing about a slip in an answer it calls right: the app refuses a right mark that carries a misconception (`src/learning/skill-map.ts`). Telling the learner about the slip needs its own change to the app, after this.

## Material
- To set Jev's two cuts: the 100 answers and marks of `2026-12-30-page-points.md`. They have been read, so they decide nothing else. The rule is in `fitCuts`: the first cut passes no more half-right and no more wrong ones than today's marker did (2 and 0), then marks the fewest right ones down; the second has the lowest sum of the two shares it gets wrong.
- To decide: 99 new answers to 11 other goals (`marker-rule.json`), nine a goal, written by Claude before any marker saw them: four meant as right (shortest, another route, full, and one with an unrelated wrong detail, `slip`), two as half right, three as wrong. The plan said 20 goals, but only these 11 of the goals left over are not rewordings of old ones. They come from eight of the ten documents.
- True marks by a fresh blind reader, on a sheet that says neither the kind of an answer nor the quote, with six obvious answers mixed in. Missing one voids the read. Done on 12-30 by gpt-6.3-astra (`2026-12-30-marker-rule/marks.json`): all six found; 45 right, 21 half, 33 not. One answer (`h5 slip`) held a mistake about the very thing the goal asks, so its last sentence was replaced and a second fresh reader marked it again; the two readers agreed on the other eight answers to that goal. The marks match what 98 of the 99 answers were written to be, so these are clean examples and real answers will be messier.

## Keep rule
In code: `verdictOn`, on the new answers, for `rule` and `jev` each against `today`. The first mark counts, as in the app. An unclear answer counts the way that is worst for the new marker. Better if all hold:
- it fixes at least 5 more unfair marks than it adds, and still does where both gave a mark;
- it is still fairer with any one document left out, and without the answers that hold a slip, each also where both gave a mark;
- it passes no more half-right and no more wrong answers, each on its own, over all answers and over those both marked, and no more of either, counted as different answers, across the 3 runs;
- it calls at most 1 more half-right answer wrong or leaves it unmarked, and at most 2 more wrong ones half right;
- it marks down no more right answers in any run, and leaves no more answers unmarked;
- it marks the case this began with right in all 3 runs.

Otherwise "not shown". That is a likely result even for a better marker: in made-up runs with guessed error rates, one that cut unfair marks from 45 to 15 in 100 was kept about 63 times in 100 if it never passed a bad answer, 25 if it passed as many as today's, and one no better 3 times. The one half-right answer allowed is there for that. A wrong mark can lower a level, so it is one and no more. Nothing extra is allowed on letting bad answers through. One lost call can also sink a good marker; if that rule alone fails, the result says so.

If Jev's cuts can't be set (a call broke on an old answer, or no cut fits), Jev is "not shown" and `rule` is still scored. "Better" stands once the answers that would change the verdict have been settled by someone who sees neither the markers nor the reader's marks.

What each result can lead to:
- `rule` better: a change to the marker's prompt for page rooms, in its own PR.
- `jev` better: its own test of a whole marking path. Jev writes no text, and the map also needs whether the answer was helped, prompted and what kind it is, which Jev was not asked. Jev marking a learner's words in the live app is Jon's call.

## Limits
Claude wrote the answers and the rule. The rule and the reader's sheet share one standard, so a gain shows a marker that follows it, not that the standard is right. The reader sees the whole document and the markers one quote. The kinds of answer are a hard mix, not how often learners write each. Academic documents, suggested goals only, no tutor's reply above the question. Nothing here is about learning.

## Spend cap
Sonnet 5.5 at low (about 600 short marks) and Jev (about 1,200 yes/no calls, cents), through `pnpm eval:tutor:ci`. Expected about $2. Hard stop at $6.

## Result
Run 52778226634, commit 4e05991c3, 1,200 marks, at most $0.92. Marks: `2026-12-30-marker-rule/run-52778226634.txt`; score with `node marker-rule.ts score`.

First marks on the 99 new answers:

| | today | rule | jev |
|---|---|---|---|
| Right answers marked down or lost, of 45 | 17 | 2 | 2 |
| The same without slips, of 34 | 8 | 2 | 1 |
| Half-right answers passed as right, of 21 | 2 | 1 | 1 |
| Wrong answers passed as right, of 33 | 0 | 0 | 0 |
| Wrong answers called half right, of 33 | 7 | 7 | 5 |
| Half-right answers called wrong or lost, of 21 | 0 | 1 | 1 |
| Answers with no mark | 0 | 2 | 0 |
| Case this began with, right in 3 runs | 0 | 3 | 3 |
| Median time | 1.04 s | 0.97 s | 0.06 s, the mark only |

- **`jev`: better, all 13 rules hold**, if the settled answers hold. Its cuts, set on the old answers, were 0.42 and 0.82.
- **`rule`: not shown.** It fails one rule only, "leaves no more answers unmarked". `h4 full` and `h2 half1` got no mark in all 3 runs, and `h9 half1` in one. All seven lost marks ended in invalid JSON or a missing `aided`; what a reliable reply would have said is not known. It also needed a second call on 49 of 300 marks, against 9 for `today`. Every right answer it did mark was called right except `h6 half2`, which all three marked down.

Settling, fixed before the second reading: a second fresh blind reader marks all 99 answers and the six obvious ones on the same sheet. An answer the two readers mark differently becomes `unclear`, which the score counts in the way worst for the new marker.

Settled: the second reader, a fresh gpt-6.3-astra given one whole document per message, found all six obvious answers and agreed on 103 of 105 items. They differ on `h6 half2` (right, then half) and `h8 wrong` (not, then half). With both `unclear` (`2026-12-30-marker-rule/settled/`), the verdicts stand: `jev` holds all 13 rules, `rule` still fails only on unmarked answers, and both fix 15 more than they add. Both readers are the same model, so close agreement is partly expected.

On the 97 answers both `rule` and `jev` marked, each made 9 errors and they disagreed on 6, so this shows no clear edge in judgment for either. Next: `rule` with a reliable reply, tested on these 99 for the repair and on fresh answers to decide, with the tutor's instructions changed at the same time, since the short tutor is told the same quote is "A full answer".

The runner and its messages are in git at 0532fa906. `evals/tutor/page-marker.ts` keeps the messages of the last test with their true marks, and runs them on the marker the app has.
