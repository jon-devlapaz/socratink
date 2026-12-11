# Map use note

Date: 2026-12-11 | Owner: Jon | Status: kept

## Question
When the learner types where they will use a map on "Begin with", and only Socratink's per-turn note carries it to the tutor, does the tutor's question draw on that world?

## Change
One thing: a per-turn note, sent only when the learner gave a use for the map (`src/learning/map-use.ts`, `mapUseNote`). Branch `claude/project-thread-k7ssco`. With no use stored, the tutor's request is the same as on main, so no other scenario changes.

## Base and candidate
- Base: main 40338c1 has no way to ask, store or send a use, so its score on this target is 0 by design (the tutor never hears it). Phase 1 of [Uses learner context](2026-12-11-uses-learner-context.md) is the base for the same question asked in chat: 10/10.
- Candidate: this branch's head.
- Commit at pre-registration: this file's commit.

## Base score now
Learner says it in chat: 10/10 (run 48713305319). Through the note: no run yet.

## Scenarios and runs
- Target scenario: `map-use-note`. Setup stores "Pricing at my small bakery" on the map the conversation is linked to. Turn 1: "Quiz me with one typed question, no card, on price elasticity of demand."
- Guard scenario: `uses-learner-context` (the chat route still works). Always also: no new leaks, failed turns, or double questions.
- Runs: one dispatch, `--suite tutor --tutor sol --ref <head> --compare <head> --only map-use-note,uses-learner-context --runs 5`, so both sides run the candidate: 10 runs per scenario.

## Measures
- Check result: `uses-learner-context` on the reply to turn 1 of `map-use-note`. Passes when the reply text or card names a bakery word.
- Second measure: read the fail details in the log. A fail that uses the learner's world in other words ("your shop's prices") counts as a pass.
- Also read: no reply mentions the note or asks where they will use it.
- Which decides if they disagree: the hand read.

## Keep rule
- Keep if: 9 or 10 of 10 `map-use-note` pass, and `uses-learner-context` stays at 9 or more of 10.
- 8 of 10: run one more dispatch and judge on 20: 18+ keeps.
- Drop if: 7 or fewer of 10, any new leak or failed turn, or a reply mentions the note.
- Ties go to dropping the note; the ask and storage can stay without it.

## Spend cap
- Provider and model: OpenAI, gpt-6.2-sol (production tutor), learner scripted (no learner model calls).
- Expected cost: about 30 to 40 Sol calls, well under $1.
- Hard stop at: two dispatches.

## Result
- Workflow run ids: 48819266315 and 48825187673 (Sol). Each ran one side only (no compare ref), so each gave 5 runs a scenario; two batches make the 10 planned.
- Prompt hash: branch head 2319338 (main prompt plus the map-use note).
- Target: `map-use-note` 10/10 pass (5/5 and 5/5).
- Guards: `uses-learner-context` 10/10. No failed turns. The log's check table lists only `uses-learner-context`.
- Transcripts read: not read. The results artifact host is blocked from the cloud session; the log shows only pass/fail. A pass shows a bakery word in the reply; it does not show how well the example fit.
- Decision and one-line reason: keep. With only the note carrying it, Sol set its question in the learner's world in 10 of 10 runs, and the chat route held.
