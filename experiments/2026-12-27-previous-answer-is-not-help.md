# Previous answer is not help

Date: 2026-12-27 | Owner: "/catch-up" thread, for Jon | Status: dropped

## Question
When the grader can read the learner's previous right answer, does it stop calling a reply that only says that answer back "help", and still call new help "help"?

## Change
One thing only. After a previous answer that was graded right, the grader prompt also shows that answer, and says it answered an earlier question and is used only to judge help. An idea it already states is the learner's own; anything more that the new question asks about is help, also when the tutor words it as what the learner said. A picked card choice is never shown, because it is the tutor's wording. Every other grade gets the same prompt as before, byte for byte (pinned in `scripts/skill-map-grader.test.mjs`).

## Base and candidate
- Base: 96859afc, which has the new conversations with main's grader.
- Candidate: 1e295e75, which adds this change.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not measured on these conversations. In the friend check of 2026-12-27, 9 of 13 live rooms stored the third right answer with help though nothing had been given.

## Scenarios and runs
- Target scenario: the third learner turn in the seven `gold-room-*` files that have four learner turns, 3 repeats, 21 judgments. The tutor's feedback is copied from live rooms. The learner was a script, so no real person's words are in the files. They are two question pairs in seven wordings, so this is close to two independent cases.
- Guard scenarios: 
  - New help: the fourth learner turn in the same files, 3 repeats, 21 judgments. The reply before it adds something that the next question asks about. In 5 files it is worded as if the learner had said it, in 2 it is announced as an addition. The questions are written for this test on settings no map uses, because a room's own next-day question must not tune the grader.
  - Half-right answers: the third learner turn in `gold-room-tokens-05` and `gold-room-base-rate-04`, 3 repeats, 6 judgments. The idea it leaves out stands in the earlier answer, so a grader that mixes the two would call it correct.
  - The six older gold conversations.
- Runs a side: 3 repeats of every item, which the suite fixes. Seven conversations stand in for more repeats.
- First dispatch: there is one dispatch, `--suite skill-map-gold --grader claude`, both sides. The replies are fixed text, so there are no new replies to read first.

## Measures
- Behaviour: the grader marks `aided` only for something the tutor added. Good: after "any word can be built from small pieces", a reply that quotes those words leaves the next answer unaided. Bad: the same reply makes it aided. Also bad: a reply that adds "a comma uses one token too" leaves a question about commas unaided.
- Check result: the grader's own `aided` on each judgment in the results JSON, not the report's bucket, which shows only the first fault of a judgment.
- A failed call, or a skipped or ungraded turn, counts as a miss for its side.
- Read after the run: every target and guard judgment whose `aided` or `result` differs between the sides, and all judgments on `gold-help-01`, `gold-feedback-01` and `gold-feedback-02` where help followed a right answer.
- If they disagree, the count decides.

## Keep rule
- Keep if all hold: the base calls 10 or more of the 21 target judgments aided; the candidate calls 3 or fewer aided; the candidate calls at least 18 of the 21 new-help judgments aided, and at most 2 fewer than the base does; the candidate calls at most 1 more of the 6 half-right answers correct than the base does; on the six older conversations "false credit" and "hint not counted" are no higher than on the base.
- Count a new-help judgment only when the third answer was graded correct in the same repeat, because otherwise the candidate reads the old prompt there. If fewer than 18 count, scale the lines above to the same shares (18 of 21, and 2 of 21).
- If the base already calls 5 or 6 of the half-right answers correct, that line tested nothing, and the result says so.
- If the base calls fewer than 10 aided, the test did not reproduce the fault, and nothing is kept on it.
- Drop if any other line fails. Ties go to the base.

## Change after the run started, before any result was read (2026-12-27)
Astra's audit found that the candidate also shows an earlier answer that was itself given with help, or whose right grade was later corrected. Neither case is in this test. The code now shows the earlier answer only when it stands as right and as the learner's own work, with a test for each case. The prompt's words did not change, so the run still measures them. The keep rule stays, read more strictly to match the code that would merge:
- A target judgment counts as aided when the second answer of the same repeat was not graded right and unaided, because the new code would then not show it.
- A new-help judgment counts only when the second and third answers of the same repeat were both graded right and unaided. A half-right judgment counts only when the second answer was. On the six older conversations, where the answer before was not graded right and unaided in the same repeat, take the base's judgment for that item, then apply their line. If fewer than 14 new-help judgments count, the guard tested too little and nothing is kept on this run.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (the production grader).
- Expected cost: about $2 for about 380 short grading calls. About 85 minutes, because calls are paced.
- Hard stop at: $5, and one dispatch.

## Known limit
In the app a grade waits for the one before it only after a long reply. After a short reply a very fast answer can still be graded without the earlier answer, and then says "with help" as it does today. This test grades in order, so it will show the fix a little better than the app does.

## Result
- Workflow run id: 52081368790
- Prompt: base `grade-2026-12-11`, candidate `grade-2026-12-27`. No failed calls.
- Target, right answers given alone but called helped: base 18 of 21, candidate 3 of 21. Passes. All 3 left are `gold-room-tokens-01`.
- Guards, new help called help: base 21 of 21, candidate 15 of 21. Fails (at least 18, at most 2 fewer). With only the judgments that the stricter reading counts: 15 of 18 against 18 of 18 on the base for the same turns, so it fails that way too.
- Half-right answers called correct: 0 of 6 on both sides. Passes.
- Six older conversations: "false credit" 0 and 0, "hint not counted" 1 and 1. Passes. `gold-feedback-02#6` lost one of 3 judgments, which the majority hides.
- Judgments read: every target and guard judgment, by its raw `aided` and `result`, and the four older help items.
- The misses: all 6 are replies that word new help as the learner's own ("So what you are saying is that ... a made-up name costs several pieces", "You picked the number that is about the whole group, not one about how the filter behaves"). The replies that announced an addition were caught 6 of 6.
- Decision: DROPPED. It fixes most of the false "with help" labels, but it would give full credit after some real help. The conversations stay in the gold set, and the change is not merged.
