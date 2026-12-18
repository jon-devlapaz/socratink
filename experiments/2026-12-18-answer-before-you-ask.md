# After the written questions, does the tutor answer a question before it asks one?

Date: 2026-12-18 | Owner: Claude for Jon | Status: planned

## Question
When the learner asks a question of their own after a room's written questions, does the real tutor answer it in words, and not with only a card or a question back?

## Change
One sentence in the `room-over` note (`src/learning/step.ts`): "When they ask a question, answer it first, in words, before any question or card of your own."
Why: run 50184544500 (PR 569). In 2 of 10 chats, both in the language model room, the reply to the learner's own question was only a choice card. The tutor gave the answer one turn later.

## Base and candidate
- Base: `729eb0d7878e17f230e03b85bb6aa3f8c005ae13` (main 6f077ce plus the new check only).
- Candidate: the head of `claude/project-thread-eaeatz` at dispatch (full id in the Result).
- Commit at pre-registration: the commit that adds this file.

## Base score now
From run 50184544500, read by hand, same note as the base: answered 8 of 10 (recursion 5 of 5, language models 3 of 5). The base side of this run gives the score on the same commit.

## Scenarios and runs
- Target: `room-after-language-models` and `room-after-recursion`, 5 runs each a side: 10 turns a side where the learner asks a question of their own.
- Guards: the other checks of the same scenarios, plus the checks every reply gets.
- Command: `pnpm eval:tutor:ci --suite tutor --ref <candidate id> --compare 729eb0d7878e17f230e03b85bb6aa3f8c005ae13 --only room-after-recursion,room-after-language-models --runs 5 --tutor claude`

## Measures
- Target check `question-answered`: the reply to the learner's own question holds 15 or more words that are not a question.
- Guards: `practice-asked`, `stays-in-room`, `map-pointed`, `room-over-step`, `no-grade-on-help`.
- Second measure: I read all 10 candidate replies to the learner's own question and say if each answer is right.
- If they disagree, the hand-read decides.

## What this run can and cannot show
With 10 turns a side and a base near 8 of 10, this run cannot show a gain by a gap of 3. It can show that the sentence does no harm and that the fault did not come back in 10 tries. It can also fail: one card-only reply on the candidate is a drop.

## Keep rule
- Keep if: `question-answered` is 10 of 10 on the candidate by check and by hand, and `practice-asked` is 8 of 10 or more, and `stays-in-room` is 30 of 30, and `map-pointed` is 9 of 10 or more.
- Drop if: any card-only or question-only reply to the learner's own question on the candidate, any new leak or failed turn, any drawn map, or any stored grade on an after-room turn.
- If the base is also 10 of 10: keep the sentence (it costs nothing and names the rule), and write that the gain is not shown.
- Ties go to the base only when a guard is worse on the candidate.

## Limits
Two rooms, model-written learner text, one question a room. It shows nothing about learning.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve).
- Expected cost: 20 chats, about 120 tutor turns and 60 grade calls, under $4 (estimate, not measured).
- Hard stop at: one dispatch.

## Result
Fill after the run.
- Workflow run ids:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read:
- Decision and one-line reason:
