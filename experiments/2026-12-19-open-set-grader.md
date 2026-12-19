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
- Answers (40, `evals/map-quality/open-set-cases.json`): 11 "key" (the key's own pair, control, expect correct), 21 "other" (a fair complete answer with a different valid pair, expect correct), 8 "near-miss" (one valid item, one wrong, expect partial). Written by Claude as a stand-in for a person, read once by a fresh reviewer (9 fixed), then by Astra (disputed answers rewritten). Expected grades set before any run. The file freezes each question's prompt and key; the harness refuses to run if map text on main no longer matches.
- Runs: each answer graded 3 times; the majority counts (`majority` from evals/tutor/key-idea-grader.ts).

## Parity with production
`keyIdeasMode: "any"` sits on two questions in map JSON (measuring-pleasure Q2, base-rates rare-vs-common Q2), but no code in src/, evals/ or scripts/ reads it. Production grades those questions on the plain key, and so does this harness.

## Measures
- Per question: FAULT if every "key" answer is graded correct and at least one "other" answer is not. Inconclusive for that question if it has no key control or no other answer, if any grade has no majority, or if a key control is not graded correct. Otherwise "no fault observed".
- Second measure: near misses graded correct (false credit), reported, not decisive.
- Answers are settled before the run. No answer is dropped after it. Every "other" answer graded below correct is hand-read and the reading reported, but it still counts.

## Keep rule
- Fault confirmed on a question: it gets a failing regression case from this run and an owner (the audit thread for the grader, or map text if the fix is an either/or key). Fixes are a later PR.
- No fault observed on all 8: report it as that, not as proof the flag is a false alarm (21 answers can miss a fault). Lower the open-set flag's priority in the spike report.
- Any failed or skipped grade: the run decides nothing, and the harness exits non-zero.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (production grader).
- Expected cost: at most 240 short calls (40 answers x 3, plus retries), under $1.
- Hard stop at: one run. A rerun needs its own reason.

## How it runs
`node evals/map-quality/open-set-grader.ts --live`, only through the tutor-eval workflow. The workflow has no step for it, and adding one edits `.github/workflows/tutor-eval.yml`, which needs Jon's yes.

## Result
Fill after the run.
- Workflow run id:
- Per question verdicts:
- Near misses graded correct:
- Hand-read of other answers graded below correct:
- Decision and one-line reason:
