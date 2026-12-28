# The best model and effort for each job

Date: 2026-12-28 | Owner: "Move Socratink to the 5.6 models" thread, for Jon | Status: planned

## Question
Which model, at which effort, should be the tutor, the grader and the map drafter, and should a separate call decide whether an answer had help? Jon asked for every permutation, to find the best setup (2026-12-28).

## Change
The model and effort of one job at a time. No prompt changes, except that the separate help check has a prompt of its own (`helpPrompt` in `evals/tutor/role-sweep.ts`), written once and frozen here. The app has no separate help check today.

## Base and candidate
- Base: every job on `claude-sonnet-5-5` at low effort, as live. It runs again in every dispatch.
- Candidates: Haiku 5.5, Sonnet 5.5, Sonnet 5.6, Opus 5.5, Opus 5.6, Fable 5.2 and GPT Sol 6.2, each at low, medium and high effort: 21 setups with the base.
- Why this covers the permutations: on frozen conversations the jobs don't feed each other, so each is scored alone. All 21 x 21 pairs of grader and help check are worked out from the saved answers. The tutor does feed the grader, so the picked full setup is run end to end in stage 4.
- Not covered: the gate and the voice gauntlet, which grade on the tutor's model; efforts above high; other prompts. The prompts were written for Sonnet 5.5, which favours the base.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Runs 52231607900 and 52254185337, on the same 23 conversations at 3 repeats: wrong credit 7 of 249, false "with help" 27 of 126, drafter wrong credit 3. Each stage reads the base again.

## Stages, scenarios and runs
1. Screen, 1 repeat: `--roles grader,help,drafter --setups all --runs 1`, the 23 gold conversations.
2. Repeat, 3 repeats: the base and the best 5 setups of each job from stage 1, the 23 gold conversations.
3. Tutor: `--roles tutor --setups all --only guards --runs 1`, then the base and the best 3 at 5 runs, twice. The learner is Haiku 5.5, and the grader and the drafter stay on the base.
4. Confirm, on 26 conversations written for this and never used to pick (`evals/skill-map/unseen/`): the base and at most 2 picks a job, 5 repeats. Then the picked full setup against the base, end to end, on the guards at 5 runs.

The unseen set has 20 rooms and 6 first chats. No room question in it is in the gold set. It holds more wrong and half-right answers than the gold set does. Its labels are checked by a second reader who has not seen them, before stage 1 is dispatched. A model wrote the conversations, so they are cleaner than real chats, and it was Opus 5.6, which may favour that model.

## Measures
- Grader, and grader with help check: wrong credit first (called right when it was not, or helped and called the learner's own), then false "with help", then how often the result agrees with the label. Counted over every judgment. An answer with no usable grade counts as one mistake.
- Drafter: wrong credit first, then right answers placed as right, then maps drawn.
- Tutor: scenario runs with no failed check, and any new leak, failed turn or double question. I also read 3 passes and 3 fails for each of the best 3. The checks find faults. They do not measure how much a learner learns, so a tutor pick is only "no worse on faults" unless it is clearly better.
- Cost and median seconds a call, for every setup.
- If counts and reading disagree, the setup is not picked.

## Pick rule, set before any result
- Stages 1 and 2 only choose what goes on. Order: fewest wrong credits, then fewest false helps, then most results right. In stage 1 a setup within 2 wrong credits of the best is a tie, and false help decides.
- A grader or a pair is kept if, in stage 4, its wrong credits are no more than the base's, and wrong credit plus false help together are at least a third lower than the base's, and its results agree with the labels at least as often, less 2 points.
- A separate help check is kept over a single grader only if it also beats the best single grader by 5 or more mistakes in stage 4, because it adds a second call and code to every answer.
- A drafter is kept if, in stage 4 and stage 2 together, its wrong credits are no more than the base's and it places at least as many right answers.
- A tutor is kept only if it has no new leak or failed turn, no guard drops by 3 or more of 10, and it is at least 5 clean runs of 100 better than the base.
- Otherwise the base stays in that job. Between two that pass and are within noise (4 judgments), the cheaper wins.
- The live settings change only on Jon's word.

## Spend cap
- Providers: Anthropic and OpenAI. Sol's price was not found, so it is counted at Opus's price.
- Expected, estimated: stage 1 $80, stage 2 $60, stage 3 $90, stage 4 $50.
- Hard stop: $100, $75, $75 and $50 for the stages, $300 in all. Code starts no call past a dispatch's limit. In stage 3 a setup that has started runs to its end, and the learner's, grader's and drafter's calls are not in the count, so stage 3 can go over by a few dollars.

## Result
Fill after the runs.
- Workflow run ids:
- Stage 1:
- Stage 2:
- Stage 3:
- Stage 4:
- Transcripts read:
- Decision and one-line reason:
