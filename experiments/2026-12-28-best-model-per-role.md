# The best model and effort for each job

Date: 2026-12-28 | Owner: "Move Socratink to the 5.6 models" thread, for Jon | Status: planned

## Question
Which model, at which effort, should be the tutor, the grader and the map drafter, and should a separate call decide whether an answer had help? Jon asked for every permutation, to find the best setup (2026-12-28).

## Change
The model and effort of one job at a time. No prompt changes, except that the separate help check has a prompt of its own (`helpPrompt` in `evals/tutor/role-sweep.ts`), written once and frozen here. The app has no separate help check today.

## Base and candidate
- Base: every job on `claude-sonnet-5-5` at low effort, as live. It runs again in every dispatch.
- Candidates: Haiku 5.5, Sonnet 5.5, Sonnet 5.6, Opus 5.5, Opus 5.6, Fable 5.2 and GPT Sol 6.2, each at low, medium and high effort: 21 setups with the base.
- Why this covers the permutations: on frozen conversations the jobs don't feed each other, so each is scored alone. All 21 x 21 pairs of grader and help check are worked out from the saved answers. The tutor does feed the grader, so the picked whole setup is run end to end in stage 4.
- Not covered: the gate and the voice gauntlet, which grade on the tutor's model; efforts above high; other prompts. The prompts were written for Sonnet 5.5, which favours the base.
- Commit at pre-registration: the last commit that changes this file before stage 1.

## Base score now
Runs 52231607900 and 52254185337, on the same 23 conversations at 3 repeats, by the older count: wrong credit 7 of 249, false "with help" 27 of 126, drafter wrong credit 3. This plan counts help as the app does (below), so stage 1 sets the base again.

## Stages, scenarios and runs
Order: the grader and the drafter went first, alone, because Astra found faults in the scoring of the help check and the tutor. Those are fixed (PR 744).

Changed after the first run and before the help check run:
- Sol 6.2 answered no call: the OpenAI account has no credit left. The other 18 setups go on without it. If it gets credit, it runs every stage it missed, beside the base.
- The help check's screen runs beside all 18 graders again, not only the base and 5, because one dispatch crosses every job with every setup and a grader costs about $0.35. The 5 graders are picked from the first run, as written below. The new grades are used for the pairs only.
- Stage 3a runs in the same dispatch as the help check, so one approval covers both: 18 setups, 1 run of `pack`, at most $70 for the two together. The tutor's screen does not depend on the help check's.

Added on 2026-12-28, before any Jev call, on Jon's "go": Jev, Typesafe's decision model, as one more help check (`evals/tutor/jev.ts`).
- Why: stage 1 showed that what separates the setups is help, and a yes/no question is what Jev is made for. On Dec 12, with one wording, it called 4 of 4 answers given alone helped. So it is asked smaller questions here, and code combines them.
- Five designs, each on Jev 1.14.0 and 1.16.0 (a preview). `plain`: the Claude help check's own definition, on the same words. `new`: does the feedback say something the learner had not? `useful`: does something it adds help with the new question? `hint`: that, or the question tips its own answer. `key`: did the tutor state a key idea of the written question that the learner had not? Where the question is a written one, code splits it from the feedback. In the other 30 of 77 answers Jev is told what counts as the question.
- A design's help score is a rule for the cut, not a chance: where parts are combined, each must reach the cut (`key`: the tutor's chance at least the cut, the learner's at most 1 less the cut), or one of them must (`hint`).
- All but `plain` also see the learner's last message or the key, which the Claude help check does not. So a win for them may come from what Jev was shown, not from Jev. If one wins, the Claude help check gets the same words in a test of its own before anything is built.
- J1, tuning, gold only: 3 repeats, at most $5, beside the base. Every repeat counts as a call: a help missed or a help invented is one wrong call. Code picks (`ranked` in `evals/tutor/jev.ts`): for each design and version, each conversation is judged with the cut from 5 to 95 in 100 that has the fewest wrong calls on the others, ties to the one nearest 50, then the lower. Designs rank by those wrong calls, then fewer missed helps, then fewer questions, then 1.14.0 before 1.16.0, then the order above.
- One rewrite of the questions is allowed after reading the misses, with one more run of the same kind. A rewritten design replaces the old one only with fewer of those wrong calls, so both stay eligible and a tie keeps the old. Then the cut is set once more on all gold conversations, and wording, version, design and cut are frozen together before stage 2. The gold score is then a selection score, not a fair estimate.
- That one Jev setup joins stage 2 as a fifth help check, under the same rules as the other four. It reaches the unseen set only as the one frozen pair finalist, so no Jev wording is ever tried on that set.
- Side count, picks nothing: Jev grades written questions by their key alone, with the December wording (D8) and cut (0.7) unchanged. On December's 107 made-up answers that rule missed 0 of 48 right answers and credited 1 of 59 others. The Sonnet 5.5 grader missed 0 and credited 3. D8 was picked on those answers, so this is its first new set. The gold set has 43 right answers with a key and only 4 others, so this can show missed credit and says almost nothing about false credit. A good count is a reason to plan a test, not a pick.

1. Screen the grader, the help check and the drafter: all 21 setups, 1 repeat, the 23 gold conversations. Go on: the base, the 5 graders with the fewest mistakes, the 4 help checks with the fewest mistakes summed over pairs with those 5, and the 4 best drafters. Fewest mistakes first. Ties: fewer wrong credits, then cheaper. The cost of a pair is the cost of both its calls. This order holds in every stage.
2. Repeat those at 3 repeats on the gold conversations, on new answers. Stage 1 answers are not pooled in. This freezes ONE finalist a job: the grader, the pair and the drafter with the fewest mistakes. A finalist with more wrong credits than the base, or no fewer mistakes, is dropped and the base stands.
3. Tutor. 3a: all 21 setups, 1 run of each of the 27 scenarios in `pack`. 3b: the base and the best 3, 5 runs each, 135 conversations a setup, on new conversations. This freezes ONE tutor finalist by clean conversations.
4. Confirm. 4a: the base and the frozen finalists only, 5 repeats, on conversations never used to pick (`evals/skill-map/unseen/`). 4b: the whole setup (tutor, single grader, drafter) against the whole base, 5 runs of `pack`, all new conversations. The room scenarios in it grade the learner's answers with the setup's own grader. Only stage 4 decides. No second finalist is tried on the unseen set.

The unseen set has 20 rooms with 55 answers, and 6 first chats with 18. No room question in it is in the gold set. It holds more wrong and half-right answers than the gold set. A model wrote it, Opus 5.6, which may favour that model, and its conversations are cleaner than real chats. Astra marked every answer without seeing the labels. Of 78, 68 matched on both result and help. For 5, help came one message earlier than the grader reads: those turns were taken out. For 5, the answer missed a small part of the key: those answers were made plain, or plainly half right, and marked again. All of this was before any model was run on the set.

## Measures
- Grader and pair: mistakes, each judgment at most one. Wrong credit: called right when it was not, or for another room, or helped and credited as the learner's own. False help: right and alone, counted as helped. No grade: an answer left without a usable one. Help is read as the app reads it (`helpInForce`): the model's word or help that code saw, and help on an answer also reaches later answers in the same room. The labels and the grades are read the same way, as one sitting. First-chat answers are left out and cost no call, because the drafter places them: they are stored from their labels first. A help reply that can't be read counts as no grade. If that takes a right grade from an answer that others follow, the pair is not ranked, because the app would have judged those later answers differently.
- Drafter: mistakes are wrong credits plus right answers not placed as right, by chat. In stages 1 and 2 its chats are the ten saved Sol chats and the first chats inside the gold conversations. In 4a they are the 6 new first chats.
- Tutor: conversations with no failed check, and any new leak, failed turn or double question. I read 3 passes and 3 fails of each 3b setup. The checks find faults. They do not measure how much a learner learns.
- Comparison: by conversation (by scenario for the tutor), because repeats of one answer are not new examples. The log prints the change in mistakes, how many conversations got better and worse, and a 95% interval from redrawing whole conversations.
- Cost and median time a call, by job.
- A setup is marked INCOMPLETE and is not ranked when a call never came back, a conversation is missing or broke, a provider failed or cut off a turn, a turn ran past its time limit, or a grade in it failed. It may be run once more. If the base is INCOMPLETE in a job, nothing in that job is ranked.
- If counts and reading disagree, the setup is not picked.

## Pick rule, set before any result. Stage 4 alone decides
- Every job: at least 4 conversations (or scenarios) better than the base, and at least 3 more better than worse. The drafter in 4a has 6 chats, so its own rule below replaces this.
- Grader: fewer mistakes than the base with the whole 95% interval below 0, no more wrong credits than the base, and results that agree with the labels at least as often, less 2 points.
- Separate help check: the pair passes the same rule against the base AND against the single grader finalist, because it adds a second call and code to every answer. It would still need to be built and tested end to end before it goes live.
- Drafter: no more wrong credits than the base and fewer mistakes, in 4a, with more chats better than worse. Six chats are few, so a pass means "safe to try", not "shown better".
- Tutor and whole setup, in 4b: no new leak or failed turn, no guard down by 2 or more of 5, at least 8 of 135 more clean conversations than the base, and more scenarios better than worse.
- Otherwise the base stays in that job. The result then says "not shown", not "the base is better".
- If the base makes 5 or fewer mistakes in 4a, that set can't show a better grader, and the result says so.
- 4b does not test the drafter: its rooms start from a map that is already drawn. So 4b shows the tutor and grader together, and the drafter rests on 4a alone. A new tutor's first chats with a new drafter are not tested at all.
- The separate help check is research only. A win there is a reason to plan it, not to ship it.
- The live settings change only on Jon's word.

## Spend cap
- Providers: Anthropic and OpenAI. Sol 6.2's price comes from price trackers that agree on $2 in and $10 out, not from OpenAI's own page, so it is counted a fifth higher.
- Jev: $0.042 per million tokens, from Typesafe's price page. Its replies are not read for their cost: each call, retries too, is counted before it starts at two characters a token, an estimate. A version that fails 20 times in a row stops. J1 may spend $10 in all, taken from stage 1's $80; nearly all of it is the base beside Jev.
- Hard stops: stage 1 $80, stage 2 $50, 3a $80, 3b $50, 4a $15, 4b $25. $300 in all. No dispatch may ask for more than $120.
- Free Anthropic credit on 2026-12-28 was $98.03, of which $48.33 expires on Dec 31. The live site may share it. Stage 1 fits in it. I ask Jon before a dispatch that could leave less than $15 of it.
- In a dispatch, code holds the money for a call before it starts and settles it from the tokens. The hold is the most the call can cost: two characters a token for the prompt and the longest reply allowed. A call that breaks or times out keeps its whole hold. A reply that reports no tokens counts as broken. One the provider turns away before it starts, such as for a rate limit, costs nothing. Ten broken calls in a row end that setup. A tutor setup holds an equal share of the limit, never less than about an eighth, and sends no request that could pass it. It starts no new conversation once three quarters of its share is spent. Results are saved after each setup.
- Across dispatches nothing in code adds them up. A run that crashed counts as its whole limit. I add each run's printed total to the table below before the next dispatch, and lower the next limit to what is left of that stage and of the $300. If the rest doesn't fit, I ask Jon.

| Stage | Run | Limit | Spent | Total |
|---|---|---|---|---|
| 1, grader and drafter | 52344479364 | $70 | $10.89 | $10.89 |

## Result
Fill after the runs.
- Workflow run ids: 52344479364 (stage 1, grader and drafter), 52359141388 (J1, Jev as help check, $0.89)
- Stage 1, grader, mistakes of 106 (wrong credit + false help + no grade). Base 11 (2 + 9 + 0). Picked: Opus 5.6 low 8 (6 + 2 + 0), Opus 5.6 medium 8 (7 + 1 + 0), Fable 5.2 low 8 (7 + 1 + 0), Opus 5.6 high 9 (7 + 2 + 0), Fable 5.2 medium 9 (8 + 1 + 0). No interval is wholly below 0. Every setup with fewer mistakes than the base gives more wrong credit, so none of them passes the pick rule as it stands.
- Every Opus and Fable setup agreed with the label on all 79 results. What separates the setups is help. Of the 13 answers that any setup credited wrongly, 10 were right answers with help. In the ones most setups missed, the tutor's reply to a right answer slipped in a new idea, often worded as if the learner had said it.
- Stage 1, drafter, mistakes of 12 chats. Base 2 (1 wrong credit, 1 right answer not placed), 10 maps drawn. 13 setups made none and drew all 12. Picked by cost: Sonnet 5.6 medium $0.14, Sonnet 5.6 low $0.15, Sonnet 5.5 high $0.18, Sonnet 5.6 high $0.20.
- J1, Jev as help check, wrong calls of 231 (77 answers, 3 repeats; 66 with help, 165 alone), missed + invented. `jev-1.16.0@hint` ranks first: 0 + 8 with each conversation judged by a cut chosen without it, 0 + 6 with the cut on all, 72. Next `jev-1.16.0@useful`, 5 + 8. On the same calls the Sonnet 5.5 help check made 8 + 19, and the Sonnet 5.5 grader's own word on help 4 + 34, with 3 more it did not grade.
- J1, with the Sonnet 5.5 grader, mistakes of 318 (wrong credit + false help + no grade). Grader alone 37 (7 + 27 + 3). With the Sonnet 5.5 help check 30 (9 + 18 + 3). With `jev-1.16.0@hint:72` 19 (4 + 12 + 3): 18 fewer than the grader alone (95% from 36 to 3 fewer), 11 fewer than with the Sonnet 5.5 help check (95% from 26 fewer to 5 more). Worked out after the run from its saved replies. Neither interval allows for `hint` being the best of ten, or for its cut being chosen on these same answers.
- J1, what is left: `hint:72` calls 2 of the 77 answers helped every time when they were not, `gold-feedback-02#2` and `gold-recursion-01#8`. At cut 50 `hint` makes 38 wrong calls, so the cut does much of the work on gold.
- J1, side count: by the written key, 1.16.0 missed 2 of 43 right answers and credited 1 of 4 that are not right. 1.14.0 missed 4 and credited 0.
- J1, limits: a selection score, on 23 written conversations. 1.16.0 is a preview. `hint` saw the learner's last message, and for a written question the feedback apart from the question. The Claude help check saw neither, so that check still owes its test on the same words.
- J1, pick: `jev-1.16.0@hint:72`, frozen. No rewrite was made. Parked on 2026-12-28: Jon agreed that credit should come only from the gate, so no more paid runs on help or tutors until that design is settled. Stages 2 to 4 have not run.
- Stage 2:
- Stage 3:
- Stage 4:
- Transcripts read:
- Decision and one-line reason:
