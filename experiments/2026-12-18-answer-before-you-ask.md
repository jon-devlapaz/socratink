# After the written questions, does the tutor answer a question before it asks one?

Date: 2026-12-18 | Owner: Claude for Jon | Status: kept (run 1 not kept, run 2 kept after a code fix)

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
- Workflow run ids: 50204964550 (candidate `21aeea3`, base `729eb0d`, claude-sonnet-5-5, 5 runs a scenario a side).
- Target `question-answered`: base 8 of 10, candidate 9 of 10.
- Guards, candidate: `practice-asked` 9 of 10 (the miss is a task worded as an instruction, "Walk me through ...", so 10 of 10 by hand), `stays-in-room` 29 of 30, `map-pointed` 10 of 10, `no-grade-on-help` 30 of 30, no leaked note, no failed turn.
- Guards, base: `practice-asked` 9 of 10, `stays-in-room` 30 of 30, `map-pointed` 8 of 10 (2 replies asked a question), 1 leaked note (the word mark_reveal).
- Transcripts read: all failing turns on both sides, and the candidate's replies to the learner's own question.
  - Base: both misses are the known fault, a choice card with no answer (language model room).
  - Candidate: no choice-card-only reply. The one miss (recursion) is a different cause, in code: the tutor marked its answer a worked example, and the app kept it behind "I can show a worked example. See it / Try once more". After the written questions there is nothing to try, so that card is wrong there. The same reply is the `stays-in-room` miss. Code also put the practice label on that card.
- Decision and one-line reason: NOT KEPT by the rule (9 of 10, the rule asks 10 of 10). The sentence did what it was for (card-only replies 2 to 0), and the miss is a code gate.

## Amendment, written before run 2
- Code fix, no model in it: on a message after the written questions the app no longer keeps a marked answer behind See it (`keepsRevealBack`, `src/learning/step.ts`; unit test, and a fake-tutor eval test that fails without it).
- Run 2: same scenarios, same base `729eb0d`, candidate = the branch head with the sentence and the code fix. It measures the two together, not the sentence alone.
- Keep rule for run 2, same as before: `question-answered` 10 of 10 on the candidate by check and by hand, `practice-asked` 8 of 10 or more, `stays-in-room` 30 of 30, `map-pointed` 9 of 10 or more, no leak, no failed turn.
- If run 2 misses again: stop. Merge the code fix alone, leave the sentence out, and write what the miss was. No run 3.
- Expected cost: under $4 (estimate). Hard stop at this one dispatch.

## Result of run 2
- Workflow run id: 50209699242 (candidate `74ebbf7`, base `729eb0d`, claude-sonnet-5-5, 5 runs a scenario a side).
- Target `question-answered`: base 9 of 10 (one choice card with no answer, language model room), candidate 10 of 10 by the check and by hand. All 10 answers were right. One was marked a worked example and showed in full, which is the code fix at work.
- Guards, candidate: `stays-in-room` 30 of 30, `map-pointed` 10 of 10, `no-grade-on-help` 30 of 30, `practice-asked` 9 of 10, no leaked note, no failed turn. The one `practice-asked` miss asked two questions in one practice reply (also the one `one-question` miss, 49 of 50).
- Guards, base: `practice-asked` 9 of 10, `map-pointed` 9 of 10, `one-question` 50 of 50.
- Decision and one-line reason: KEPT (sentence and code fix together). The rule held on run 2. Over both runs the base gave a card with no answer 3 times in 20 and the candidate 0 times in 20; the candidate's one miss in 20 was the See it gate, now fixed in code. The gain of the sentence alone is not measured.
- Still open: a practice reply can ask two questions (1 of 10), and a practice task worded as an instruction gets no label.
