# Open-set keys: does the grader credit a fair other pair?

Date: 2026-12-19 | Owner: map quality thread | Status: planned (free part built; paid run waits on a workflow step)

## Question
When a written question asks for "two" things from an open set and the key names one pair, does the production grader give full credit to a fair, complete answer that names a different valid pair?

## Change
None to the app. This measures today's grader on fixed answers. It is the next step Astra named for the map quality spike (experiments/2026-12-18-map-quality-spike.md).

## Base and candidate
- Base: production grader (`gradeAnswer` with the room's key ideas as target), claude-sonnet-5-5.
- Candidate: none. One-sided measurement.
- Commit at pre-registration: this commit.

## Base score now
None yet. This is the first run.

## Scenarios and runs
- Questions (8, all on main): AI agents agent-loop Q2, context-window Q2, retrieval Q2, prompt-injection Q2; language models word-vectors Q3, explain-a-reply Q4; utilitarianism measuring-pleasure Q2, Q4.
- Answers (39, `evals/map-quality/open-set-cases.json`): 10 "key" (the key's own pair, control, expect correct), 21 "other" (a fair complete answer with a different valid pair, expect correct), 8 "near-miss" (one valid item, one wrong, expect partial). Written by Claude as a stand-in for a person, read once by a fresh reviewer, 9 fixed. Expected grades set before any run.
- Runs: each answer graded 3 times; the majority counts (`majority` from evals/tutor/key-idea-grader.ts).

## Measures
- Per question: FAULT if every "key" answer is graded correct and at least one "other" answer is not. Control failed (a "key" answer not graded correct) decides nothing for that question.
- Second measure: near misses graded correct (false credit), reported, not decisive.
- A hand-read of every "other" answer graded below correct: is it really fair and complete? An answer that fails the hand-read is dropped from the count, and the drop is reported.

## Keep rule
- Fault confirmed on a question: it gets a failing regression case from this run and an owner (the audit thread for the grader, or map text if the fix is an either/or key). Fixes are a later PR.
- Clean on all 8: the open-set flag is a false alarm for this grader; say so in the spike report and drop it as a fault candidate.
- Any failed grade: the run decides nothing.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (production grader).
- Expected cost: at most 234 short calls, under $1.
- Hard stop at: one run. A rerun needs its own reason.

## How it runs
`node evals/map-quality/open-set-grader.ts --live`, only through the tutor-eval workflow. The workflow has no step for it, and adding one edits `.github/workflows/tutor-eval.yml`, which needs Jon's yes.

## Result
Fill after the run.
- Workflow run id:
- Per question verdicts:
- Near misses graded correct:
- Hand-read drops:
- Decision and one-line reason:
