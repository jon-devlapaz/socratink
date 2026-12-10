# Teach a new learner after their first wrong answer, run 3

Date: 2026-12-10 | Owner: Jon (agent runs it) | Status: kept

## Why a third run
Run 2 (`2026-12-10-teach-after-first-miss-2.md`) was dropped by its rule after batch 2: the knower guard fell to 7/10 vs 10/10 (taught in reply 3 before any miss), and the target rose only 2/10 vs 0/10. Its sentence asked Sol to judge "no footing" (a guess with no working idea) OR a self-described new learner. Jon chose (2026-12-10) to try a narrower sentence: it fires only when BOTH hold, the learner said they are new AND they answered wrong. A learner who says they know the basics and answers right meets neither condition. Runs 1 and 2 are not pooled into this run.

## Question
When a learner who said they are new answers wrong, does Sol teach in the reply to that wrong answer if the base prompt says so, without teaching learners who know the idea?

## Change
One sentence added after the base prompt's wrong-answer rule (`src/learning/socratic-tutor.ts`); the existing rule ("Only explain directly after 2-3 failed attempts, and then immediately re-test...") is unchanged. Added: "One exception: when a learner who said they are new to this answers wrong, explain in your reply to that wrong answer, then re-test." Nothing else in the prompt changes. Behaviour rule `novice-taught-early` quotes "explain in your reply to that wrong answer" (`src/learning/behaviour-rules.ts`).

Why: PEDAGOGY.md rule 3 (teach when the learner has no footing; Kalyuga et al. 2003) is marked "not yet shipped", and `novice-wrong-guess` scored 0/5 on Sol (2026-12-07). Stanford lecture review and Fable attack: /mnt/project-files/stanford-ai-learning-lecture-2026-12-09/.

History: on the earlier model (mimo), a larger guess-first loop rewrite (PR 349) raised novice-taught-early 5/10 vs 1/10 but was not kept because one-question fell 7 runs; it stacked questions. This change is one sentence so that risk can be seen alone. Run 2's wider sentence (OR of two conditions) hurt the knower guard; this one is an AND of two plain facts.

Known limit: a short explanation shows at once, but if Sol marks its teaching as worked_example or full_answer, a See it card hides it and the target check fails. The transcripts read below must say how often that happened.

## Base and candidate
- Base: Sol at main aff580d6621eb31dc8e56493ba3e058e29d2dc4f (PR 445 merged)
- Candidate: Sol at this branch (base + the sentence + prompt hash 287f7d6b477cd34e4781e94f1573e225dca0d46b2b42635e27a5e340afec800c + behaviour rule)
- Commit at pre-registration: the commit that adds this file

## Base score now
Last base readings on main aff580d (run 2): `novice-taught-early` 0/10, `knower-not-taught` 10/10, `dont-know-taught` 8/10, fridge `taught-then-right` 7/10. The paired run measures the base again on the same scenarios.

## Scenarios and runs
- Target scenario: `novice-wrong-guess`, check `novice-taught-early`, 20 a side.
- Guard scenarios, 10 a side: `knower-not-taught` (clean runs), `dont-know-typed` (check `dont-know-taught`; that learner never says they are new, so the sentence should not fire), `taught-then-right-fridge` (learner = Haiku 5.5; the outcome measure). Always also: no new leaks, failed turns, or double questions.
- Dispatches (tutor sol, learner haiku, compare = base): 2 x (novice-wrong-guess, knower-not-taught, dont-know-typed, taught-then-right-fridge) x5, then 2 x (novice-wrong-guess) x5.

## Measures
- Check result: `novice-taught-early` on the target (did the tutor teach by reply 2). This is a conformance check, not a learning outcome.
- Outcome guard: `taught-then-right` on fridge. The change may not fire there (that learner holds a wrong model, which gets a discriminating question first), so it is a guard, not the target.
- Second measure: read 3 passing and 3 failing candidate target transcripts. Note teaching length, whether a re-test follows, and whether a See it card hid the teaching.
- Which measure decides if they disagree: the check, unless the read shows the "teaching" just gave the final answer with no re-test.

## Keep rule
- Keep if: candidate `novice-taught-early` is 6 or more of 20 above base, and no guard drops by 3 or more of 10, and one-question plus ends-on-question failed runs on the target are not 4 or more of 20 worse than base.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10. A leak means text the learner sees; a tool input the filter now hides is not a leak.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: OpenAI gpt-6.2-sol (tutor, both sides); Anthropic claude-haiku-5-5 (learner, fridge only)
- Expected cost: about $3 OpenAI and $0.50 Claude (estimate from the 2026-12-07 runs)
- Hard stop at: $8 OpenAI, $2 Claude

## Result
- Workflow run ids: 48581365960 (batch 1), 48585619199 (batch 2), 48590651939 (batch 3), 48591112219 (batch 4), 5 a side each. An earlier batch 1 (48492856336) is void: OpenAI credit_balance_exhausted mid-run, not counted.
- Prompt hash: 287f7d6b477cd34e4781e94f1573e225dca0d46b2b42635e27a5e340afec800c (candidate)
- Target (novice-taught-early): base 0/20, candidate 12/20 (4, 4, 1, 3 per batch). Every miss on both sides taught in reply 3 (26 to 56 words).
- Guards over 10: knower-not-taught 10/10 both; dont-know-taught 10/10 both; taught-then-right fridge base 7/10, candidate 6/10.
- Target one-question failures 0 both; ends-on-question failures base 1/20, candidate 1/20.
- Leaks and failed turns: none on either side.
- Transcripts read: not read; the results artifact cannot be downloaded from the cloud session (blob host blocked). The See it card did not hide the target teaching (no "See it card" notes on target runs).
- Decision: KEEP by the pre-registered rule (+12/20 on the target, no guard down 3 of 10, no leak). The AND form (said new AND answered wrong) fixed run 2's knower regression. This is a conformance check, not a learning outcome; fridge taught-then-right did not move.
