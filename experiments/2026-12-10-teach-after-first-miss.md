# Teach after the first no-footing miss

Date: 2026-12-10 | Owner: Jon (agent runs it) | Status: dropped (by rule, batch 1)

## Question
When a learner's first wrong answer shows no footing, does Sol teach in the reply to that miss if the base prompt allows it, without teaching learners who know the idea?

## Change
One sentence in the base prompt's wrong-answer rule (`src/learning/socratic-tutor.ts`). Before: "Only explain directly after 2-3 failed attempts". After: "Explain directly after 2-3 failed attempts, or after the first miss when it shows no footing (a guess with no working idea behind it, or from a learner who said they are new to this): give a short explanation." Nothing else in the prompt changes. New behaviour rule `novice-taught-early` quotes the sentence (`src/learning/behaviour-rules.ts`).

Why: PEDAGOGY.md rule 3 (teach when the learner has no footing; Kalyuga et al. 2003) is marked "not yet shipped", and `novice-wrong-guess` scored 0/5 on Sol (2026-12-07). Stanford lecture review and Fable attack: /mnt/project-files/stanford-ai-learning-lecture-2026-12-09/.

History: on the earlier model (mimo), a larger guess-first loop rewrite (PR 349) raised novice-taught-early 5/10 vs 1/10 but was not kept because one-question fell 7 runs; it stacked questions. This change is one sentence so that risk can be seen alone.

Known limit: a short explanation shows at once, but if Sol marks its teaching as worked_example or full_answer, a See it card hides it and the target check fails. The transcripts read below must say how often that happened.

## Base and candidate
- Base: Sol at main da4f72dea48f40092037639737408f3282234405
- Candidate: Sol at this branch (base + the sentence + prompt hash + behaviour rule)
- Commit at pre-registration: the commit that adds this file

## Base score now
Last base reading: `novice-wrong-guess` 0/5 on Sol (2026-12-07). The paired run measures the base again on the same scenarios.

## Scenarios and runs
- Target scenario: `novice-wrong-guess`, check `novice-taught-early`, 20 a side.
- Guard scenarios, 10 a side: `knower-not-taught` (clean runs), `dont-know-typed` (check `dont-know-taught`), `taught-then-right-fridge` (learner = Haiku 5.5; the outcome measure). Always also: no new leaks, failed turns, or double questions.
- Dispatches (tutor sol, learner haiku, compare = base): 2 x (novice-wrong-guess, knower-not-taught, dont-know-typed, taught-then-right-fridge) x5, then 2 x (novice-wrong-guess) x5.

## Measures
- Check result: `novice-taught-early` on the target (did the tutor teach by reply 2). This is a conformance check, not a learning outcome.
- Outcome guard: `taught-then-right` on fridge. The change may not fire there (that learner holds a wrong model, which gets a discriminating question first), so it is a guard, not the target.
- Second measure: read 3 passing and 3 failing candidate target transcripts. Note teaching length, whether a re-test follows, and whether a See it card hid the teaching.
- Which measure decides if they disagree: the check, unless the read shows the "teaching" just gave the final answer with no re-test.

## Keep rule
- Keep if: candidate `novice-taught-early` is 6 or more of 20 above base, and no guard drops by 3 or more of 10, and one-question plus ends-on-question failed runs on the target are not 4 or more of 20 worse than base.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: OpenAI gpt-6.2-sol (tutor, both sides); Anthropic claude-haiku-5-5 (learner, fridge only)
- Expected cost: about $3 OpenAI and $0.50 Claude (estimate from the 2026-12-07 runs)
- Hard stop at: $8 OpenAI, $2 Claude

## Result
- Workflow run ids: 48467513487 (batch 1, 5 a side). Batch 2 (48468021302) cancelled before approval; batches 3-4 not dispatched. No spend after batch 1.
- Prompt hash: 240a57b84b37b2f3cc65cd1756a573453ac1eaaad660d0fa7ea6214806dc9368 (candidate)
- Target (novice-taught-early): base 0/5, candidate 3/5. Candidate misses taught in reply 3 (39 and 81 words).
- Guards: knower-not-taught check 5/5 both; dont-know-taught base 5/5, candidate 4/5 (the miss was a See it card); taught-then-right fridge base 4/5, candidate 5/5. Ends-on-question failed runs base 4/20, candidate 3/20 (Sol's "Explain your prediction." after the question, both sides).
- Leak: candidate knower-not-taught run 5, turn 4, wrote a mark_reveal input (`{"kind":...`) as visible text after prose. Base had none. The app's filter strips such JSON only at the start of a reply, so main can leak it too.
- Transcripts read: not read; the results artifact cannot be downloaded from the cloud session (blob host blocked).
- Decision: DROP by the pre-registered rule ("any new leak"). Jon chose (2026-12-10) to keep the rule, fix the leak class first as its own trust PR, then re-run this change under a fresh pre-registration. The target signal (3/5 vs 0/5) is encouraging but is 5 runs a side, inside noise.
