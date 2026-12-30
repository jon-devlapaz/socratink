# A marker with a written rule, and Jev, against today's marker

Date: 2026-12-30 | Owner: Jon | Status: draft, for review; nothing built or run

## Question
On answers to a goal from the learner's own page, does a marker that is told what right and half right mean, or Jev asked the same thing, mark fewer fair answers down than today's marker, without letting wrong ones through?

## Why
Today's marker marked down 27 of 59 answers a blind reader called right (`2026-12-30-page-points.md`). A key by another model did not cure it (13 of 29). The marker's instructions never say what `correct` and `partial` mean. That this is the cause is a guess. This run tests it.

## Markers
All see the same question, answer and quote from the page, the key a page room has today.
- `today`: `gradeAnswer` as it is, Sonnet 5.5 at low.
- `rule`: the same call, with these words in place of "Judge the content, not the confidence of the wording":
  > correct: the answer does everything the question asks, in any words and by any sound route. The least a fair teacher would accept is enough. partial: it gives a needed part, and leaves out or gets wrong another needed part. wrong: it gives no needed part, or turns the explanation around. The key idea is one line of a document: use it to check the facts, not as a list of what must be said. A mistake about something the question does not ask never changes the result; name it in misconception.
- `jev`: jev-1.16.0, two yes/no questions with the same rule: does the answer do everything the question asks; does it give a needed part and not turn the explanation around? Code: right when the first reaches its cut, half when only the second does, else wrong.

The sentence on mistakes follows Jon's answer to the open card. If he says half right, it changes in all three places: `rule`, `jev` and the true marks.

## Material
- To set things: the 100 answers and marks of `2026-12-30-page-points.md`. They have been read, so they decide nothing. Jev's two cuts are picked on them by code, by the keep rule's order: no more passes than `today`, then fewest marked down.
- To decide: 100 new answers to 20 other goals from run 52701563837, five a goal as before, written before any marker is run. True marks by a fresh blind reader on the same sheet, planted answers included.

## Keep rule
On the new answers, first mark, for `rule` and `jev` each against `today`:
- marks down at least 5 fewer right answers, and still fewer with any one document left out;
- passes no more half or wrong answers, in the first run or any of the 3;
- calls at most 2 more wrong answers half right, and at most 2 more half-right ones wrong;
- a failed, late or skipped mark counts as a right answer marked down.

If both hold, `rule` is the pick unless Jev marks down at least 5 fewer than it, because the app's marker also gives the note and the fields the map needs, which Jev does not. Also printed, deciding nothing: how often the two agree, and the marks when they do, to see whether a pair (Jev first, Sonnet when unsure) is worth a test of its own.

## Limits
Claude writes the answers and the rule. The rule and the reader's sheet share their meaning, so a gain shows the marker follows a stated rule, not that the rule teaches better. Academic documents, suggested goals only. Question without a tutor's reply above it. No signal on learning.

## Spend cap
Sonnet 5.5 at low (about 1,200 short marks) and Jev (about 1,200 yes/no calls), through `pnpm eval:tutor:ci`. Expected about $3. Hard stop at $6.

## Result
Fill after the run.
