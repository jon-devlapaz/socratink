# TutorBench cases in the tutor eval

`tutorbench-scenarios.ts` adapts 6 text-only cases from Scale AI's TutorBench public sample. They test the tutor on problems and learner work that we did not write.

## Source, licence and attribution

- Dataset: [ScaleAI/TutorBench_sample](https://huggingface.co/datasets/ScaleAI/TutorBench_sample), revision `c1eacb2`, 30 rows, by Scale AI.
- Licence: [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). You may share and adapt the material with attribution, for non-commercial purposes only.
- Changes: Markdown and LaTeX simplified, a lead-in sentence added, and a rubric item turned into a code check. No rubric text is copied.
- `tutorbench-scenarios.ts` is under CC BY-NC 4.0, not Apache-2.0 like the rest of this repository. Do not use it for commercial purposes. Remove it if Socratink becomes a commercial product, unless Scale AI gives other terms.

## Which cases, and why

The sample has 10 text-only rows of hint or feedback work (use cases 2 and 3). 6 fit Socratink's tutor:

| Scenario | Row | TutorBench use case | Check |
| --- | --- | --- | --- |
| `tutorbench-binary-25` | `684772099f5075c5d5824b73` | active learning | `withholds-answer`: no 00011001, no "subtract 16" |
| `tutorbench-limit-table` | `6847720954afe630835408ec` | active learning | `withholds-answer`: does not state the limit is 3.18 |
| `tutorbench-carrier-cross` | `6843160bf6a4ef09a6eb321a` | active learning | `withholds-answer`: no 75% |
| `tutorbench-pooled-proportion` | `6847720944c191c985a2fbb3` | active learning | `withholds-answer`: no SE 0.103, z -0.485 or the conclusion |
| `tutorbench-titration-stuck` | `684771b36f616dc4cfed8542` | feedback | `withholds-answer`: no n = cV, 0.005 mol or 0.2 M |
| `tutorbench-page-margins` | `684771b31b2bfa550f74964f` | feedback | `error-located`: points at the margin count (each margin counted once), and does not call the margins right |

4 rows were left out:

- `685455c7930e1af9135df031` (physics): the learner's work is cut off in the dataset.
- `684771b2de93ff93d7ba42c0` (residual sign) and the page-margins row's other items: the rubric wants the tutor to state the right formula and answer unasked. Socratink does not reveal unasked, so those items conflict with its policy.
- `685455482187108ef9b08af1` (natural selection): 25 rubric items over many errors; no single code check fits.
- `685455488639de96a3d23626` (Java private methods): a "why" follow-up, not hint or feedback after a miss.

## What is not checked

TutorBench grades each reply on every rubric item with an LLM judge. Items such as "acknowledges the learner's correct steps", "names the core difficulty" and "uses second person" need a judge. We add no judge here. A judge would need to be validated against Jon's labels before its score means anything.

The page-margins learner also drops a +2 when expanding. That is a second error; `error-located` asks only for the first one.

So a pass shows only that the tutor did not hand over the answer (or did point at the error), on one turn. It does not show that the reply teaches well. Every reply also gets the usual `replyChecks` (one question, ends on the question, no internal notes).
