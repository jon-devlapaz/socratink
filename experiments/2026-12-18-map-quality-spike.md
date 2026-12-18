# Map quality checker (spike)

Date: 2026-12-18 | Owner: map quality thread | Status: spike done, no paid run, nothing in the app changed

## Question
Can an offline checker catch the faulty written questions in our curated maps before a learner sees them, and at what cost in false alarms and money?

## Where the idea comes from
[AustinAWay/Speedrun](https://github.com/AustinAWay/Speedrun) (LAE, MIT) checks every practice question before it ships: code rejects shape faults (wording giveaways, the key's words in the stem, one answer much longer), then a solver that never sees the key answers from the course facts alone, and a second solver with no facts tests whether the wording gives the answer away. A question that fails is fixed and checked again, or dropped. We took the blind-solver idea and the strict split between what each role may see. We did not take narration, atoms or the research pipeline.

## What was built
`scripts/map-quality.mjs` (tests in `scripts/map-quality.test.mjs`). It reads one curated map and:
- runs free rules in code: `asks-fewer` (prompt asks for fewer things than the key holds), `open-set-key` ("name two ways" with a fixed key), `lesson-states-key` (the lesson shown before checks 2 to 4 holds their key), `prompt-states-key`, `near-duplicate`, `other-room`;
- writes a task pack for three model roles, each blind to what it must not see: **asked** (question + one key idea, no lesson: must a full answer to exactly this question contain it?), **solve** (lesson + question, no key: answer as a learner who read only the lesson), **accuracy** (question + key: false idea, off-question idea, or another fair answer the key would mark partly right);
- reads model answers back (`--answers`) and scores flags against a list of known faulty questions (`--faulty`).

It calls no model. Usage: `node scripts/map-quality.mjs <map.json> [--pack tasks.json] [--answers answers.json] [--faulty ids.json]`.

## Test set
The 148 written questions of all 5 maps as they stood before PR 551 (`8cfd779^`). PR 551 fixed 22 of them whose key asked for more than the prompt (one reader by hand, a second reader checked). Ids in `experiments/map-quality/pr551-faulty.json`. Caveat: one fault class only, and the readers may have missed some, so a "false alarm" below can be a real fault.

## How the model roles were run
By Claude Sonnet subagents inside this session, not through the API or the eval workflow: no API credit was spent. Each role got only its own pack file. "Asked" ran twice on all 148 questions (308 key ideas, shuffled across maps); solve, judge and accuracy ran on the language models map (32 questions). Raw answers: `experiments/map-quality/run-2026-12-18/`.

Two runs came back unusable and show why the real checker must validate model output: one "asked" pass gave the same stock reason for every row (its verdicts are kept, but are weaker), and the first accuracy pass returned "no faults" for all 32 in 28 seconds and was thrown away and rerun with a per-task "what I checked" line.

## Result on the 148 questions (22 faulty)

| Check | Flagged | Caught | False alarms |
|---|---|---|---|
| Free rule `asks-fewer` | 65 | 19 | 46 |
| Model "asked", pass 1 | 40 | 18 | 22 |
| Model "asked", pass 2 | 37 | 16 | 21 |
| Model, either pass flags | 55 | 21 | 34 |
| Model, both passes flag | 22 | 13 | 9 |
| Free rule and both passes | 17 | 13 | 4 |

- The free rule was written after seeing the 22, so its numbers are optimistic. It is a triage, not a verdict: code cannot tell "one question that needs two ideas" from "asks for one, key wants two".
- One model pass is noisy: 37 of 308 key-idea verdicts (12%) flipped between the two passes. "Foolproof" cannot rest on one call.
- Missed by every check: base rates judge-evidence Q2 ("What would you ask first, and why?" with a key of two things to ask). The judges read "first" as allowing one; the PR 551 readers read the key as the full answer.

Hand-read of the 9 questions both passes flagged but PR 551 did not fix (one reader, me):
- 2 are real faults of another kind, still on main: AI agents prompt-injection Q2 and retrieval Q2 ask "name two" from an open set, and the key fixes one pair.
- 2 are clear false alarms: utilitarianism consequences Q1 and Q3 ask the learner to explain each speaker, which the judge missed.
- 5 are borderline (the second key idea restates or defines the first): base rates rare-vs-common Q2, language models prompt-examples Q3 and writing-loop Q2, recursion base-case Q3 and merge-sort Q4.

## Result on the language models map only (32 questions)
- **Lesson-only solver, judged against the key:** 8 questions where a learner who read only the lesson missed a key idea. 3 are PR 551 faults. 5 are lesson gaps, unchanged on main: tokens Q4 (punctuation counts as tokens), training Q3 (patterns about the world), training Q4 (numbers fixed when training ended), prompt-examples Q4 (numbers change only in training), explain-a-reply Q3 (the sure tone is the style of its training text). The tutor may teach these in between, so this says "the lesson alone does not teach it", not "the question is wrong".
- **Accuracy review:** no false key idea. 2 open-set keys: word-vectors Q3 and explain-a-reply Q4.

## Live on main now (current maps)
`open-set-key` flags 10 questions: 8 open sets (AI agents agent-loop Q2, context-window Q2, retrieval Q2, prompt-injection Q2; language models word-vectors Q3, explain-a-reply Q4; utilitarianism measuring-pleasure Q2 and Q4) and 2 closed sets that are fine (base rates updating Q2, judge-evidence Q2). PR 551 already named measuring-pleasure as residual 2. **Not shown:** whether the production grader actually marks a fair other pair "partly right". That needs a failing test first (real grader on fair alternative answers for the 8), which is a paid run, so these are candidates, not filed faults.

## Cost if run through the API (estimate, not measured)
About 1,000 calls for every role on all 148 questions (2 "asked" passes of 308, plus solve, judge and accuracy). Each call is short (about 250 tokens in, 50 out, plus thinking). At Sonnet 5.5 list price ($2 in, $10 out per million) that is roughly $3 to $5 a full run, about half with the batch API. Haiku 5.5 would be far cheaper but is untested here.

## What "foolproof" would take
No single check gets there. What the numbers support is a gate on map edits, like Speedrun's stop-before-ship:
1. Free rules on every edit (seconds, in CI).
2. Two blind model passes of "asked", plus the lesson-only solver and the accuracy review.
3. Any flag from step 2 goes to a person; a question ships only when clean or approved.

On this set that catches 21 of 22 and puts about one question in four in front of a person. Fewer flags (both passes must agree) drops to 13 of 22.

## Not done
- No paid run and no workflow suite: a suite edits `.github/workflows/tutor-eval.yml`, which needs Jon's yes.
- No held-out test: the 22 were used to write the free rules. A fair test needs new faults found blind.
- The lesson-gap and open-set candidates are not filed as faults: each needs a failing test and an owner first (project rule, 12-18).
