# Explain the missing fact first

Date: 2026-12-07 | Owner: Jon (agent ran it) | Status: dropped

## Question
When a learner's wrong model rests on a fact they could not work out alone, does Sol teach more if it explains that fact before asking its one question?

## Change
One sentence added to the wrong-mental-model rule in `src/learning/chat-policy.ts`: "If their model rests on a missing fact they could not work out alone, such as what a machine does inside, first explain that fact in two or three plain sentences, then ask that one question."

Why: in the learner ruler (2026-12-07), Sol taught the fridge idea 5/10 and the gateway tutor 9/10. Sol kept asking questions the learner could not answer without the fact that a fridge moves heat out the back.

## Base and candidate
- Base: Sol at a561646 (PR 426 head: ruler result + widened tides key)
- Candidate: Sol at this branch (base + the one sentence + prompt hash)
- Commit at pre-registration: 8ef4b8b (branch claude/explain-missing-fact-1796673481, not merged)

## Base score now
From the ruler runs at 0186c85 (same prompt): fridge 5/10, tides 10/10 after the key fix. The paired run measures the base again on the same commit.

## Scenarios and runs
- Target scenario: taught-then-right-fridge, 20 a side (learner = Haiku 5.5)
- Guard scenarios: taught-then-right-tides and knower-not-taught, 10 a side each. Always also: no new leaks, failed turns, or double questions.
- Dispatches (5 runs a scenario each): 2 x (fridge, tides, knower-not-taught), then 2 x (fridge).

## Measures
- Check result: taught-then-right on fridge.
- Second measure: read 3 passing and 3 failing candidate fridge transcripts to see whether the explanation, not luck, made the difference.
- Which measure decides if they disagree: the check, unless the read shows the tutor just gave the exam answer word for word.

## Keep rule
- Keep if: candidate fridge is 6 or more of 20 above base fridge, and no guard drops by 3 or more of 10.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: OpenAI gpt-6.2-sol (tutor, both sides); Anthropic claude-haiku-5-5 (learner)
- Expected cost: about $2 OpenAI and $0.40 Claude (estimate from the ruler runs)
- Hard stop at: $3 Claude, $5 OpenAI

## Result
- Workflow run ids: 47905909785, 47911181272 (10 a side). The 2 fridge-only dispatches were not run (see decision).
- Prompt hash: 83d59ceab028df2a6ceadcacc5f910630b52fd8d5a365c7f757d61d47c85a522 (candidate)
- Target (taught-then-right, fridge): base 6/10, candidate 7/9 (1 run ended on a failed first turn, error after 509 ms).
- Guards: tides taught-then-right 9/10 both sides. knower-not-taught clean runs base 7/10, candidate 6/10. Both sides add "Explain your prediction." or "Walk me through your reasoning." after the question (base 7 times in 30 chats, candidate 4), so that ends-on-question failure is Sol's, not this change's.
- Transcripts read: not read; the check gap was too small to need it.
- Decision: DROP (not shown). Fridge moved about +1 of 10, far from the +6 of 20 rule, and the candidate had 1 failed turn. The last 2 fridge-only runs were skipped: they could not plausibly close a gap that size, so the spend would not change the decision. That skip is a change from the plan, recorded here.
- Side finding: Sol puts a short instruction after its question in about 1 of 4 chats, on main. That is a real ends-on-question slip worth its own fix.
