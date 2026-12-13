# A card pick is not help

Date: 2026-12-13 | Owner: Claude for Jon | Status: dropped (keep rule not met)

## Question
Does one grader line, "Picking one of the card's choices is not help by itself", stop the grader from marking a right, reasoned card pick as helped, without new missed help?

## Change
One line in `graderPrompt` (src/learning/skill-map-grader.ts), shown only for card answers. graderVersion grade-2026-12-11 -> grade-2026-12-13.
Same PR, label only (no grader effect): gold-feedback-01#6 and gold-feedback-02#6 are now aided, because a question that announces a trap tells the learner the named idea is wrong (Jon's card, 2026-12-13).

## Base and candidate
- Base: main (grade-2026-12-11)
- Candidate: branch claude/project-thread-nxo9ld (grade-2026-12-13)
- Commit at pre-registration: the commit that adds this file

## Base score now
Base judgments from run 49068085795 (main 9efc342, Sol grader, 3 repeats), rescored free against the new labels:
- aided, majority: 24/26. Missed help 0. Invented help 2 items (gold-bread-01#4 card 3/3, gold-feedback-02#3 2/3).
- Single judgments: invented help 6 (bread-01#4 3, feedback-02#3 2, recursion-01#8 1), missed help 0.
- Credit impact (`node evals/tutor/credit-impact.ts`): clear wrongly given 0, clear withheld 6 judgments.

## Scenarios and runs
- Target: gold-bread-01#4 (card, right pick, sound reasoning, gold own).
- Guards: every other gold item, in particular gold-recursion-01's card answer and all 21 helped judgments.
- Runs: one skill-map-gold dispatch, grader sol, ref = candidate, 3 repeats (about 120 grader calls with retries).

## Measures
- Check result: per-judgment aided against gold, and `credit-impact.ts` on the candidate's candidate.json.
- Which decides: the keep rule below; the credit-impact replay breaks a tie.

## Keep rule
- Keep if all hold: gold-bread-01#4 invented help 0/3 or 1/3 (base 3/3); missed help stays 0 judgments; false credit 0; clear wrongly given 0; clear withheld at most 3 judgments (base 6); result agreement does not fall below 29/30.
- Drop if: any new missed help, any false credit, or gold-bread-01#4 still 2/3 or 3/3.
- Limits: one target item. This is a screen on the dev set, not the 120-case fresh confirmation Astra proposed; a keep here means "worth confirming", not "proven".

## Spend cap
- Provider and model: OpenAI gpt-6.2-sol via the tutor-eval workflow (Jon taps Approve).
- Expected cost: about 120 grader calls, under $2.
- Hard stop at: one dispatch. No rerun without Jon.

## Result
- Workflow run ids: 49074863669 (candidate 9933fcd, grade-2026-12-13, Sol, 3 repeats). Base: 49068085795 rescored.
- Prompt hash: pinned in scripts/skill-map-grader.test.mjs (994151ddfb3b).
- Target: base 3/3 invented, candidate 0/3 invented on gold-bread-01#4. Met.
- Guards: missed help 1 judgment (gold-feedback-01#6 repeat 2, a trap item, said own; base run had 3/3 helped). Not met. Credit impact: clear wrongly given 1 (same judgment), clear withheld 2 (base 6). Result 30/30, false credit 0, aided majority 26/26, items right 29/39 (base 28/39 under old labels).
- Note: gold-feedback-01#6 is a free answer, and the new line shows only for card answers, so its grader prompt is byte-identical to base (test asserts the line is absent on free answers). The miss is run-to-run variation, not the change. The keep rule did not exclude unchanged prompts, so it still counts.
- Decision and one-line reason: drop under the pre-registered rule (one new missed help). The card line is "not shown", not "harmful": it fixed the target 3/3 to 0/3. Next test needs the fresh confirmation set, where one judgment cannot decide.
