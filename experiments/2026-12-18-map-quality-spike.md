# Map quality checker (spike)

Date: 2026-12-18 | Owner: map quality thread | Status: spike done, reviewed by Astra, no paid run, nothing in the app changed

## Question
Can an offline checker catch the faulty written questions in our curated maps before a learner sees them, and at what cost in false alarms and money?

## Where the idea comes from
[AustinAWay/Speedrun](https://github.com/AustinAWay/Speedrun) (LAE, MIT) checks every practice question before it ships: code rejects shape faults (wording giveaways, the key's words in the stem, one answer much longer), then a solver that never sees the key answers from the course facts alone, and a second solver with no facts tests whether the wording gives the answer away. A question that fails is fixed and checked again, or dropped. We took the blind-solver idea and the strict split between what each role may see. We did not take narration, atoms or the research pipeline.

## What was built
`scripts/map-quality.mjs` (tests in `scripts/map-quality.test.mjs`). It reads one curated map and:
- runs free rules in code: `asks-fewer` (prompt asks for fewer things than the key holds), `open-set-key` ("name two ways" with a fixed key), `lesson-states-key` (the lesson shown before checks 2 to 4 holds their key), `prompt-states-key`, `near-duplicate`, `other-room`;
- writes a task pack for three model roles, each blind to what it must not see: **asked** (question + one key idea, no lesson: must a full answer to exactly this question contain it?), **solve** (lesson + question, no key: answer as a learner who read only the lesson), **accuracy** (question + key: false idea, off-question idea, or another fair answer the key would mark partly right);
- reads model answers back (`--answers`) and scores flags against a list of known faulty questions (`--faulty`). The read fails unless "asked" holds two complete passes and every given role answers every task with a valid verdict and a reason, so an empty or partial model run can never read as clean.

It calls no model. Usage: `node scripts/map-quality.mjs <map.json> [--pack tasks.json] [--answers answers.json] [--faulty ids.json]`. To redo the numbers below: `git show 8cfd779^:src/learning/curated-maps/<map>.json > /tmp/<map>.json`, then `--answers experiments/map-quality/run-2026-12-18/<map>.answers.json`.

## Test set
The 148 written questions of all 5 maps as they stood before PR 551 (`8cfd779^`). PR 551 fixed 22 of them whose key asked for more than the prompt (one reader by hand, a second reader checked). Ids in `experiments/map-quality/pr551-faulty.json`. Caveat: one fault class only, and the readers may have missed some, so a "false alarm" below can be a real fault.

## How the model roles were run
By Claude Sonnet subagents inside this session, not through the API or the eval workflow: no API credit was spent. Each role got only its own pack file. "Asked" ran twice on all 148 questions (308 key ideas, shuffled across maps); solve, judge and accuracy ran on the language models map (32 questions). Answers, one file per map: `experiments/map-quality/run-2026-12-18/`.

Two runs came back weak. In "asked" pass 1, one subagent (154 rows) gave one stock reason per verdict, and the other gave a stock reason for every "yes"; its verdicts are kept. The first accuracy pass returned "no faults" for all 32 in 28 seconds and was thrown away and rerun with a per-task "what I checked" line. Keeping one and dropping the other was a judgement made after seeing them, with no rule set beforehand; Astra flagged this, and the checker now rejects rows with no reason, though it cannot tell a stock reason from a real one. A future run needs its rejection rule written before it starts.

## Result on the 148 questions (22 faulty)

| Check | Flagged | Caught | Flagged but not fixed by PR 551 |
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

"Flagged but not fixed by PR 551" is not the same as a false alarm: the other 126 questions were never shown to be clean. Hand-read of the 9 questions both passes flagged but PR 551 did not fix (one reader, me):
- 2 are real faults of another kind, still on main: AI agents prompt-injection Q2 and retrieval Q2 ask "name two" from an open set, and the key fixes one pair.
- 2 are clear false alarms: utilitarianism consequences Q1 and Q3 ask the learner to explain each speaker, which the judge missed.
- 5 are borderline (the second key idea restates or defines the first): base rates rare-vs-common Q2, language models prompt-examples Q3 and writing-loop Q2, recursion base-case Q3 and merge-sort Q4.

## Result on the language models map only (32 questions)
- **Lesson-only solver, judged against the key:** 8 questions where a simulated learner who read only the lesson missed a key idea. A solver that misses an idea does not prove the lesson lacks it. 3 are PR 551 faults. 5 are lesson gaps, unchanged on main: tokens Q4 (punctuation counts as tokens), training Q3 (patterns about the world), training Q4 (numbers fixed when training ended), prompt-examples Q4 (numbers change only in training), explain-a-reply Q3 (the sure tone is the style of its training text). The tutor may teach these in between, so this says "the lesson alone does not teach it", not "the question is wrong".
- **Accuracy review:** no false key idea found, which does not prove every idea is right. 2 open-set keys: word-vectors Q3 and explain-a-reply Q4.

## Live on main now (current maps)
`open-set-key` flags 10 questions: 8 open sets (AI agents agent-loop Q2, context-window Q2, retrieval Q2, prompt-injection Q2; language models word-vectors Q3, explain-a-reply Q4; utilitarianism measuring-pleasure Q2 and Q4) and 2 closed sets that are fine (base rates updating Q2, judge-evidence Q2). PR 551 already named measuring-pleasure as residual 2. **Not shown:** whether the production grader actually marks a fair other pair "partly right". That needs a failing test first (real grader on fair alternative answers for the 8), which is a paid run, so these are candidates, not filed faults.

## Cost if run through the API (estimate, not measured)
About 1,000 calls for every role on all 148 questions (2 "asked" passes of 308, plus solve, judge and accuracy). Each call is short (about 250 tokens in, 50 out, plus thinking). At Sonnet 5.5 list price ($2 in, $10 out per million) that is roughly $3 to $5 a full run, about half with the batch API. The bigger cost is a person reading the flags (next section).

## What "foolproof" would take
Not yet shown. The detector is promising; the evidence does not support a shipping gate. What was measured: two "asked" passes, flag on either, catch 21 of 22 and send 55 of 148 questions (37%) to a person, before adding the solver and accuracy flags. Requiring both passes to agree cuts that to 22 flags but catches only 13 of 22. The solver and accuracy roles ran on one map only, so no number above is the performance of a full gate.

Astra's better gate, if one is built later: free rules as warnings only; one blind "asked" pass on changed questions, and a second pass only on questions the first cleared (same as "either pass", fewer calls); lesson coverage and factual accuracy kept as separate checks with their own evidence.

But the stronger test is the grader, not the key: a learner cares whether a fair answer gets credit, not whether two models agree about the key. So the next step comes before any gate.

## Next step (Astra)
Test the 8 open-set questions against the production grader. A person first writes, for each, several clearly valid other answers and a few near misses, with the expected grade recorded before the run. That shows whether the open-set keys actually cost learners credit, and it leaves permanent regression cases either way. It is a paid run and the grader is the audit thread's, so it goes through them and the eval workflow.

## Next step, done 2026-12-19
The grader test ran (experiments/2026-12-19-open-set-grader.md, run 50444762373). 7 of the 8 open-set questions are real faults: fair answers with another valid pair got correct 2 times in 21. So the free open-set-key rule found real faults on main, not false alarms.

## Astra's review
Done 2026-12-18 in Freehand from the report and the script (not the raw answers); reply saved on Jon's Mac at `~/Documents/Socratink-Muse/map-quality-spike-astra.md`. Its points and what changed:
- PR 551 is a good regression set, a poor benchmark: one fault class, rules written after seeing it, the other 126 not shown clean. Stated above.
- Reviewer load was understated as "one in four"; it is 37%. Fixed.
- 21 of 22 is not the gate's measured performance. Fixed.
- "False alarms" meant "not fixed by PR 551". Column renamed.
- Keeping one weak pass and rerunning another needs rules set beforehand. Stated.
- Solver misses and a clean accuracy pass prove less than claimed. Stated.
- The script failed open on empty or partial model answers, and the judge instructions were missing. Fixed with a failing test first; the judge instructions are now in the script (`judgeTasks`).
- Cost left out human review. Stated.

## Not done
- No paid run and no workflow suite: a suite edits `.github/workflows/tutor-eval.yml`, which needs Jon's yes.
- No held-out test: the 22 were used to write the free rules. A fair test needs new faults found blind.
- No gate is built, and none should be before the grader test above.
- The lesson-gap and open-set candidates are not filed as faults: each needs a failing test and an owner first (project rule, 12-18).
