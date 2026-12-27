# Previous answer is not help

Date: 2026-12-27 | Owner: "/catch-up" thread, for Jon | Status: planned

## Question
When the grader can read the learner's previous right answer, does it stop calling a reply that only says that answer back "help", and still call new help "help"?

## Change
One thing only. After a previous answer that was graded right, the grader prompt also shows that answer, with two sentences: an idea it already holds is the learner's own, and anything the tutor adds that the new question asks about is help. Every other grade gets the same prompt as before, byte for byte (pinned in `scripts/skill-map-grader.test.mjs`).

## Base and candidate
- Base: the branch's first commit, which adds only the gold conversations and lets them carry a room's written key. The grader is main's.
- Candidate: the branch's second commit, which adds this change.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not measured on these conversations. In the friend check of 2026-12-27, 9 of 13 live rooms stored the third right answer with help though nothing had been given.

## Scenarios and runs
- Target scenario: the third learner turn in the seven `gold-room-*` files, 3 repeats, 21 judgments. The tutor's feedback is copied from live rooms; the learner's words are close copies.
- Guard scenarios: the fourth learner turn in the same files, where the reply before it adds something new that the next question asks about, 3 repeats, 21 judgments. Written by hand. Also the six older gold conversations.
- Runs a side: 3 repeats of every item, which the suite fixes. Seven conversations stand in for more repeats.
- First dispatch: there is one dispatch, `--suite skill-map-gold --grader claude`, both sides. The replies are fixed text, so there are no new replies to read first.

## Measures
- Behaviour: the grader marks `aided` only for something the tutor added. Good: after "any word can be built from small pieces", a reply that quotes those words leaves the next answer unaided. Bad: the same reply makes it aided. Also bad: a reply that adds "a comma uses one token too" leaves a question about commas unaided.
- Check result: the grader's own `aided` on each judgment in the results JSON, not the report's bucket, which shows only the first fault of a judgment.
- A failed call, or a skipped or ungraded turn, counts as a miss for its side.
- Read after the run: every target and guard judgment whose `aided` differs between the sides.
- If they disagree, the count decides.

## Keep rule
- Keep if all hold: the base calls 10 or more of the 21 target judgments aided; the candidate calls 3 or fewer aided; the candidate calls at most 2 fewer of the 21 guard judgments aided than the base does; on the six older conversations "false credit" and "hint not counted" are no higher than on the base.
- If the base calls fewer than 10 aided, the test did not reproduce the fault, and nothing is kept on it.
- Drop if any other line fails. Ties go to the base.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (the production grader).
- Expected cost: about $2 for at most about 370 short grading calls. About 80 minutes, because calls are paced.
- Hard stop at: $5, and one dispatch.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Judgments read:
- Decision and one-line reason:
