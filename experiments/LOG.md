# Experiment log

Historical runs, not current policy or human outcomes. See [tutor rules](../PEDAGOGY.md) and [evaluation decisions](../README.md#verify).

| Date | Experiment | Decision | Runs | Cost |
| --- | --- | --- | --- | --- |
| 2026-12-07 | [Explain the missing fact first](2026-12-07-explain-missing-fact.md) | Drop: fridge base 6/10, candidate 7/9, rule needed +6/20 | 47905909785, 47911181272 | about $0.20 Claude, $1 OpenAI (estimate) |
| 2026-12-07 | [Learner ruler](2026-12-07-learner-ruler.md) | Drop: gateway 17/18 vs Sol 15/20, exam check 9/10 vs blind read | 47772119554, 47880547445 | about $0.40 Claude, $1 OpenAI (estimate) |
| 2026-12-08 | [Model-written gauntlet listeners](2026-12-08-gauntlet-questions.md) | Drop: lesson answers passed 44/70, rule needed 63; misconceptions failed 69/69 | 48116069548 | about 350 Sol calls, not measured |
| 2026-12-08 | [Model-written gauntlet listeners, run 2](2026-12-08-gauntlet-questions-2.md) | Drop by rule: written 68/70, rule needed 69 (2 provider overload errors); lesson 64/70 and misconceptions 68/68 passed | 48129848200 | about 350 Sol calls, not measured |
| 2026-12-08 | [Model-written gauntlet listeners, run 3](2026-12-08-gauntlet-questions-2.md) | Drop: model gates passed (70/70, 66/70, 70/70) but blind read found 6 defects, rule allows 2 | 48141787423 | about 350 Sol calls, not measured |
| 2026-12-08 | [Grade help on the new question](2026-12-08-help-on-new-question.md) | Not kept on this run: base already judged target #3 right on mimo; guard bread#8 right to false credit (flipped both sides); aided 17/19 vs 18/19 | 48192561760 | at most 552 mimo calls, not measured |
| 2026-12-09 | [Grade help on the new question, run 2](2026-12-08-help-on-new-question.md) | Keep: base invents help on Sol-style item, aided 20/24 base vs 24/25 candidate, 2 fixed 0 broken, gates pass | 48207041816 | at most 672 mimo calls, not measured |
| 2026-12-09 | [Grade help on the new question, run 3 on Sol](2026-12-08-help-on-new-question.md) | Keep: Sol aided 17/24 base vs 20/24 candidate, help invented 4 items to 2, result 24/24 both, no guard drop | 48219736511 | at most 672 Sol calls, not measured |
| 2026-12-10 | [Partial answer not finished](2026-12-10-partial-answer-not-finished.md) | No change needed: base Sol 10/10 left the missing part to the learner; scenario kept as a guard | 48591789500 | about 20 Sol calls, not measured |
| 2026-12-10 | [Teach after the first no-footing miss](2026-12-10-teach-after-first-miss.md) | Drop by rule after batch 1: one new mark_reveal JSON leak; target 3/5 vs 0/5, guards held. Leak fix first, then a fresh run | 48467513487 | 1 of 4 batches, about $1 OpenAI, $0.20 Claude (estimate) |
| 2026-12-10 | [Teach after the first no-footing miss, run 2](2026-12-10-teach-after-first-miss-2.md) | Drop by rule after batch 2: knower guard 7/10 vs 10/10 (taught before any miss); target 2/10 vs 0/10; no leaks | 48485142983, 48487940698 | 2 of 4 batches, about $2 OpenAI, $0.40 Claude (estimate) |
| 2026-12-10 | [Teach a new learner after their first wrong answer, run 3](2026-12-10-teach-new-learner-after-wrong-answer-3.md) | Keep: target 12/20 vs 0/20, knower and dont-know 10/10 both, fridge taught-then-right 6/10 vs 7/10, no leaks | 48581365960, 48585619199, 48590651939, 48591112219 | 4 batches, about $3 OpenAI, $0.50 Claude (estimate) |
| 2026-12-11 | [Uses learner context](2026-12-11-uses-learner-context.md) | No change needed: base Sol 10/10 used the learner's bakery in a later question; scenario kept as a guard | 48713305319 | about 20 Sol calls, not measured |
| 2026-12-11 | [Map use note](2026-12-11-map-use-note.md) | Keep: the note alone put the learner's bakery in Sol's question 10/10; chat-route guard 10/10; no failed turns | 48819266315, 48825187673 | about 30 Sol calls, not measured |
| 2026-12-11 | [Guard pack first run](2026-12-11-guard-pack-first-run.md) | Gate fails: 3 of 5 guards clean 3/3; dont-know-typed 1/3 (See it card before teaching), map-use-note 2/3 (text after the question); no failed turns | 48893264902 | 35 Sol tutor turns, cost not measured |
