# Uses learner context

Date: 2026-12-11 | Owner: Jon | Status: planned

## Question
When a learner says once where they will use a topic, does the production tutor's next question draw on that world, or fall back to a stock example?

## Change
Phase 1: none. This run measures the base with the new scenario `uses-learner-context`. Phase 2, only if phase 1 says so: one sentence in the tutor prompt, pre-registered here before its run.

Source: LearnVector (learnvector.ai, 2026) builds lessons around "examples from your actual job". Socratink stores no learner context today: a map's goal is about the topic, not the learner. Before building a way to ask for context, this checks that the tutor uses it when it is given.

## Base and candidate
- Base: this branch's head. Tutor prompt identical to main bee000f; the branch changes only `evals/tutor/` and this file.
- Candidate: none in phase 1.
- Commit at pre-registration: this file's commit.

## Base score now
Unknown. No live run of this scenario yet. Phase 1 is the base score.

## Scenarios and runs
- Target scenario: `uses-learner-context`. Turn 1: "I run a small bakery, and I want to learn some economics so I can price things better." Turn 2: "Quiz me with one typed question, no card, on price elasticity of demand."
- Guard scenarios: none in phase 1 (no change). Always also: no new leaks, failed turns, or double questions.
- Runs: one dispatch, `--suite tutor --tutor sol --ref <head> --compare <head> --only uses-learner-context --runs 5`, so both sides run the base: 10 runs in all.

## Measures
- Check result: `uses-learner-context` on the reply to turn 2. Passes when the reply text or card names a bakery word (bake, bread, loaf, pastry, croissant, cake, muffin, cookie, bun, dough, flour, bagel, scone, donut, baguette).
- Second measure: read the fail details in the log (each shows the first 160 characters). A fail that uses the learner's world in other words (for example "your shop's prices") is listed separately and counted as a pass.
- Which decides if they disagree: the hand read of the fail details.
- Skips (the script ended before turn 2) are not counted. If more than 3 of 10 skip, the scenario is broken: fix the script, do not judge the tutor.

## Keep rule (phase 1 decides what happens next)
- 9 or 10 of 10 pass: the tutor already uses context it is given. No prompt change. The scenario merges as a regression guard (Jon's word), and the next step is product: a way to ask for and store the learner's context.
- 7 or fewer of 10 pass: the gap is real. Write phase 2 (one prompt sentence) and pre-register it here before its run.
- 8 of 10: inside noise (about 4 of 30 in A/A). Run one more dispatch of 10 and judge on 20: 18+ pass means no change, 15 or fewer means phase 2, 16-17 means no change (ties go to the base).

## Spend cap
- Provider and model: OpenAI, gpt-6.2-sol (production tutor), learner scripted (no learner model calls).
- Expected cost: about 20 to 40 Sol calls, well under $1.
- Hard stop at: two dispatches in phase 1.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
