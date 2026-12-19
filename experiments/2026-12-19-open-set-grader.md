# Open-set keys: does the grader credit a fair other pair?

Date: 2026-12-19 | Owner: map quality thread | Status: done (run 50444762373, 2026-12-19)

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
- Workflow run id: 50444762373 (approved by Jon 15:26Z, 120 grades, 0 failed, 1 repeat split: measuring-pleasure Q2#2, majority partial).
- Per question verdicts: FAULT on 7 of 8: context-window Q2, retrieval Q2, prompt-injection Q2, word-vectors Q3, explain-a-reply Q4, measuring-pleasure Q2, measuring-pleasure Q4. Agent-loop Q2 inconclusive: control #3 (a step cap plus "a fixed plan, then answer") came back partial, and both other answers did too.
- Fair other answers graded correct: 2 of 21 (explain-a-reply #2 and #3). 18 partial, 1 wrong (prompt-injection #3: allow-list plus rate limit, wrong 3/3).
- Key controls graded correct: 10 of 11.
- Near misses graded correct: 0 of 8 (all partial, as expected).
- Hand-read of other answers graded below correct (all still count): every one names two valid items that answer the prompt as asked. Some partly overlap a key idea: word-vectors #3 ("wasteful" = key idea 1), measuring-pleasure Q4 #4 (the price holds more than pain, close to key idea 1), prompt-injection #3 (an allow-list is a kind of permission limit). Those still got partial or wrong, so the grader asks for the key's own second idea, not a valid second one. Agent-loop control #3 is my weak case: "a fixed plan" is only arguably a done test.
- Decision and one-line reason: FAULT CONFIRMED on 7 questions. The production grader holds an open-set answer to the key's one pair, so a learner who answers fairly with another valid pair is told "partly right". This is wrong credit, a trust bug. The reproducing test is this suite (`--suite open-set-grader`). Owner of the fix is the audit thread (grader and map text). The fix is a later PR: either the key says "any two valid X, for example ..." and the grader is told to accept any valid pair, or the prompt narrows to the items the key names. `keyIdeasMode: "any"` would not fix it as written: it means one idea is enough, not "any valid pair".

## Amendment 1 (2026-12-19, before run 2): the fix
- Change: map text only, no grader change. Each of the 8 questions now names the parts it asks for ("one for when the job is finished, and one for when it never will be", "one about its cost, and one about meaning"). Where a fair answer inside a named part was not covered, the key widens inside that part (for example retrieval: "a poor query" joins ranking). explain-a-reply Q4 keeps its prompt; its first key idea now names the class ("two things a page read back cannot explain, such as ...").
- Free failing test: `scripts/map-quality.test.mjs` "no curated question asks for two things from an open set while its key names one pair" fails on main (all 8) and passes on the fix. base-rates updating Q2 and judge-evidence Q2 are listed as closed sets.
- Answers for run 2 (42, `evals/map-quality/open-set-cases.json`): 10 key controls kept from run 1 (agent-loop #3, the weak control, dropped); 24 fair answers and 8 near misses written by a fresh agent that saw only the reworded prompt and the lesson, never the key. Expected grades set before the run: fair = correct, near-miss = partial.
- Run: `--suite open-set-grader --ref <fix branch>`, 42 x 3, at most 252 calls, under $1. Base = run 1 on main (same grader, same model).
- Keep rule (Jon: "It doesn't have to be perfect"): land the fix if fault questions drop from 7 to 2 or fewer, fair answers graded correct reach 18 of 24 or more (run 1: 2 of 21), near misses graded correct stay at 1 of 8 or fewer, and key controls stay at 9 of 10 or more. Otherwise rework the questions that still fault and run once more.

## Result, run 2
- Workflow run id: 50509015618 (fix commit 8444232; 126 grades, 0 failed, 0 repeats split).
- Fault questions: 2 of 8 (run 1: 7). prompt-injection Q2 (fair #3: sandboxed browser, plus approval when an action does not match the request) and measuring-pleasure Q2 (fair #3: rights, a person as a means to a total) each had one fair answer graded partial. measuring-pleasure Q4 inconclusive: control #2 (disgust is not pain; some refuse at any price) came back partial; all three fair answers got correct.
- Fair answers graded correct: 22 of 24 (run 1: 2 of 21).
- Key controls graded correct: 9 of 10.
- Near misses graded correct: 0 of 8.
- Decision: KEEP. Every bar in Amendment 1 is met (faults 2 <= 2, fair 22/24 >= 18, near misses 0/8 <= 1, controls 9/10 >= 9). The two remaining partials are both answers that make a fair point a little away from the key's words; left as they are (Jon: "It doesn't have to be perfect"). The suite stays as the regression test for these 8 questions.

## Amendment 2 (2026-12-19, after Astra's audit of PR 621, before run 3)
Astra (full reply on Jon's Mac, ~/Documents/Socratink-Muse/name-two-fix-astra.md; summary /mnt/project-files/name-two-fix-2026-12-19/astra-audit-summary.md): keep the merge, fix forward two Important items.
- measuring-pleasure Q4 gave away its second idea ("whether pains can be priced at all", negated, is the key). Rewritten with her wording: "Why might two people who find the worm equally unpleasant name different sums? Even if everyone answered honestly, what assumption would you still need to compare different pains using dollars?" Key: a concrete reason for the different sums; the assumption that pains share one money scale, the same for every person. Cases refreshed: 1 key control, 3 fair answers and 1 near miss from a fresh agent blind to the key, and Astra's vague non-example ("People differ, and prices can be misleading.").
- The checker's "closed" exemption was a magic-word pass (only 4 of 8 prompts reached it; "two kinds of" slipped through). Now every count prompt, "two kinds of" included, is flagged for review, and the curated test passes only prompt and key pairs that were reviewed exactly (the frozen cases here, plus the two base-rates closed sets). Negative tests: an unrelated "one ... and one" sentence, a three/two mismatch, a reviewed prompt with a one-pair key.
- Run 3: the same suite on the fix branch, 42 x 3. Keep rule for measuring-pleasure Q4: key control correct, at least 2 of 3 fair answers correct, 0 of 2 near misses correct. The other 7 questions are unchanged since run 2: reported, not decisive.

## Result, run 3
- Workflow run id: 50521449997 (fix commit a01d1e0; 126 grades, 0 failed, 1 repeat split).
- measuring-pleasure Q4 (rewritten): key control correct; fair 2 of 3 correct (#4, pride or a dare as the reason, got partial); near misses 0 of 2 correct (Astra's vague non-example graded wrong 3/3). KEEP by Amendment 2.
- The 7 unchanged questions: fair answers correct 19 of 21 (run 2: 20 of 21 on the same answers). The same two partials as run 2 (prompt-injection #3, measuring-pleasure Q2 #3), plus explain-a-reply Q4 #3 split 2 to 1 for partial (correct 3/3 in run 2): grader noise on unchanged text. Near misses 0 of 6 correct; controls 7 of 7.
- Decision: KEEP. Fault questions by the strict rule are 4 of 8, each on one fair answer of three; no near miss got credit in any run.
