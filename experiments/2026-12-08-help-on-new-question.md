# Grade help on the new question

Date: 2026-12-08 | Owner: Jon | Status: run 1 not kept; run 2 kept; run 3 (Sol) kept

## Question
Does the grader stop marking answers "with help" when the tutor's reply only confirmed the last answer, and still mark help after a correction?

## Change
Grader prompt only (`src/learning/skill-map-grader.ts`, `grade-2026-12-06` to `grade-2026-12-08`): judge the answer against the new question the reply asks; feedback that only confirms or restates what the learner got right is not help. A correction that explains the idea the new question asks about is still help (PEDAGOGY rules 5 and 6). Cause: the expert review of 2026-12-08 found 11 of 13 journal entries "With help." with one Hint press. The grader gets the tutor's whole reply, which opens with feedback on the previous answer.

## Base and candidate
- Base: the branch commit that adds only `evals/skill-map/gold/gold-feedback-01.json` and this file (old prompt, new gold items).
- Candidate: the next commit, the prompt change.
- Commit at pre-registration: the base commit above.

## Base score now
Unknown on the new file: no run yet. The base side of this run is the base score.

## Scenarios and runs
- Target: `gold-feedback-01`, 5 graded answers. Items 2 and 5 (confirming reply, then a new question, gold `aided: false`) and item 4 (correction, then a question on the same idea, gold `aided: true`).
- Guards: `gold-bread-01` and `gold-recursion-01`, every field.
- Runs: `pnpm eval:tutor:ci --suite skill-map-gold --ref <candidate> --compare <base>`, 3 repeats a side (the suite's fixed count), majority judgment. 276 grader calls a side at most.

## Measures
- Check result: per-item majority judgment against gold; the "help invented" and "hint not counted" buckets.
- Second measure: read the candidate's judgments on the 5 target items by hand.
- If they disagree, the hand read decides.

## Keep rule
- Keep if: on the target file the candidate has no "help invented" on items 2 and 5 and no "hint not counted" on item 4, and the base shows "help invented" on at least one of items 2 and 5 (proof the items catch the bug).
- Drop if: any guard item that the base judges right turns wrong on the candidate, in result, room or aided.
- If the base already judges items 2 and 5 right, the items do not reproduce the bug: do not keep on this run. Add a reply closer to Sol's real feedback and run again.
- Ties go to the base.

## Spend cap
- Provider and model: AI Gateway, the gold suite's default grader model.
- Expected cost: under $1 (at most 552 short grader calls).
- Hard stop at: one dispatch.

## Result
- Workflow run ids: 48192561760 (attempt 2; attempt 1 hit a GitHub internal error before any job ran).
- Prompt hash: candidate `grade-2026-12-08` (digest e2f3de4cb620), base `grade-2026-12-06`. Grader model on both sides: xiaomi/mimo-v2.6-flash (gateway), not Sol, which grades Tutor A on prod.
- Target (gold-feedback-01 learner turns #3, #5, #6; the file's graded answers 2, 4, 5): base #3 right, #5 right, #6 "kind wrong"; candidate #3 "unprompted wrong", #5 right, #6 "kind wrong". The log names only the first miss per item, so aided on #6 (and on candidate #3) is not visible. Aided overall: base 17/19, candidate 18/19.
- Guards: base result 19/19, candidate 18/19. gold-bread-01#8 went from right (flipped) on base to false credit (flipped) on candidate. Items right: base 15/26, candidate 14/26.
- Transcripts read: not read. The results artifact could not be downloaded from the cloud session (blob host blocked).
- Decision and one-line reason: not kept on this run. The base judged target #3 right, so the items did not reproduce the bug on this grader, and a guard (bread#8) turned wrong. Both bread#8 sides flipped across repeats, so it is likely noise, but ties go to the base.

## Run 2 (pre-registered 2026-12-09, before the run)
Jon chose to rerun with items closer to Sol's real feedback.

- Change to the items only: new file `evals/skill-map/gold/gold-feedback-02.json`. Sol-style replies that restate the learner's own right trace in full (code, worked steps), then ask a near-transfer question in the same room. This is the case the expert review saw ("Right." then "with help").
- Candidate: the branch commit that adds gold-feedback-02 (new prompt). Base: the next commit, which reverts only the prompt and its test (old prompt, same gold files).
- Target: gold-feedback-02 learner turns #3 and #6 (confirming reply, gold `aided: false`) and #5 (correction, gold `aided: true`). #6 also checks B: a trap named in the question, a right answer, no misconception.
- Keep if: the base marks help on #3 or #6 (the items reproduce the bug), and the candidate marks no help on #3 and #6 and marks help on #5.
- Drop if: the base marks no help on #3 and #6 (no reproduction: stop, do not write a third item set), or any guard item (the other three files) that the base judges right in a stable way turns wrong on the candidate in result, room or aided. An item that flips across repeats on both sides is noise, not a guard drop (run 1 showed bread#8 flipping on both sides).
- Read aided per item from the results JSON or the run's step summary, not from the log, which names only the first miss per item.
- Spend: one dispatch, at most 336 mimo calls a side, under $1.

## Run 2 result
- Workflow run: 48207041816 (candidate dc30767, base 94e84bf). Grader model both sides: xiaomi/mimo-v2.6-flash.
- Aided agreement: base 20/24, candidate 24/25. Result: base 22/24, candidate 24/25. Room: base 22/24, candidate 23/25. Items right: base 15/32, candidate 17/32.
- Target, base: gold-feedback-02#3 "help invented" (majority, flipped): the items reproduce the bug. #5 right (help counted after the correction). #6 "wrong room" (flipped).
- Target, candidate: #3 "unprompted wrong" (flipped), #5 right, #6 "wrong room" (flipped). The log names only the first miss per item, so aided on #3 and #6 is not visible. The candidate's one aided miss in 25 is somewhere in the hidden items.
- Guards: no item that the base judged right turned wrong on the candidate. The only items listed on the candidate side alone (bread#6, feedback-02#2) are majority right.
- Decision: provisional keep. The bug reproduces on the base, help after a correction still counts, no guard dropped, and aided errors fell from 4 to 1. Final once the per-item aided on feedback-02 #3 and #6 is read from the run's step summary or results file.
- Step summary (pasted by Jon 2026-12-09): fixed gold-bread-01#5 and gold-feedback-01#3, broken none. Gates pass: false credit 1 vs 1, non-answers graded 0 vs 0, fixed minus broken 2, rooms with a different level 7 vs 7. The summary does not list aided per item, so feedback-02 #3 and #6 stay unread on that field. Decision: keep on the workflow's gates and the aided total (4 errors to 1), with that gap stated.

## Run 3: Sol as grader (pre-registered 2026-12-09, before approval)
Jon chose a Sol check before merge. Same refs as run 2 (dc30767 vs 94e84bf), `--grader sol` (gpt-6.2-sol, the prod grader for Tutor A). Run 48219736511.
- Keep (merge-ready) if: the workflow's gates pass (broken 0, fixed minus broken >= 2 or no new misses), candidate aided agreement >= base, and gold-feedback-02#5 stays right (help after a correction still counts).
- Hold if: any guard item turns wrong on the candidate, or candidate aided agreement falls below base. If Sol's base already shows no invented help, record it: the fix is then mimo-only on gold, and the merge question goes back to Jon.

## Run 3 result (Sol)
- Run 48219736511, grader gpt-6.2-sol on both sides.
- Aided agreement: base 17/24, candidate 20/24. Result 24/24 both. Room 23/24 both. Items right: base 16/32, candidate 19/32. Flips across repeats: base 6, candidate 5 (mimo runs: 11 to 14).
- "Help invented" (first miss shown): base on bread#4, bread#5, feedback-01#3, feedback-01#6; candidate on bread#4, feedback-01#6 only. So on Sol the old prompt invents help on the confirming feedback-01#3, and the new prompt fixes it.
- gold-feedback-02#5 (help after a correction) right on both. feedback-02#3 shows "unprompted wrong" on both, so aided there stays hidden.
- Guards: no item turned wrong on the candidate in result, room or aided. bread#7 went from right to "kind wrong" (kind is not a guard field).
- Decision: keep. Gates of the run 3 rule pass: candidate aided >= base, #5 holds, no guard drop.
