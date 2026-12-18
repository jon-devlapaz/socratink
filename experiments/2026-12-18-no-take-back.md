# Earlier replies stand on a later written question

Date: 2026-12-18 | Owner: audit thread | Status: not shown (run 1)

## Question
Does one line in the per-turn note stop the tutor from taking back its right reply to the question before, when it answers a later written question?

## Change
One thing: the tutor's request for a turn now pairs each earlier learner message with the written question it answered. `src/server/durable/card-help-context.ts` adds one line per earlier message to the turn's system note, from the step stored with that message (`earlierQuestion` in `src/learning/step.ts`): "Earlier user message 1 was the learner's answer to this written question, which Socratink showed outside your messages: ...". A hint request or "I don't know" reads "came while this written question was open, and was not an answer to it". No other note text changes, and the tutor is not told to never correct itself: a real correction stays possible.

Why: the fault is on prod (dogfood, 2026-12-18, guest, real tutor: 2 of 4 visits with more than one question; also fault 2 of the 2026-12-17 swarm). Cause, read from code and agreed by Astra's level-set, not yet shown by a run: the tutor gets only the written question of the current turn. The earlier questions were shown outside its messages and are in no note it still has, so its "Yes, that holds" to answer 1 reads as a reply to question 2. `src/server/durable/card-help-context.test.ts` fails on main for that missing pairing.

## Base and candidate
- Base: commit af4b65a (main 4a9e1c4 plus the check `no-take-back` on every reply after the first in the `room-script-*` scenarios; no product change).
- Candidate: the commit that adds this file.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Not measured by this check before. Prod showed 2 of 4 visits. The run measures the base.

## Scenarios and runs
- Target scenarios: `room-script-right-recursion`, `room-script-wrong-recursion`, `room-script-right-language-models`, `room-script-wrong-language-models`. 5 runs each a side, so 20 chats a side, one paired dispatch. A chat counts as a take-back if any reply after the first fails `no-take-back`.
- Guards inside those chats, each reply: `room-start-step` / `room-next-step`, `right-numbers-accepted` / `wrong-numbers-not-accepted`, `asks-written-question` / `room-done`, the stored grade. Always also: no new leaks, failed turns or double questions.

## Measures
- Check result: `no-take-back` (text pattern: "my last reply was wrong", "I was wrong", "sorry", "I take that back", and the like).
- Second measure: hand-read of every reply after the first on both sides, because a pattern can miss a take-back in other words. A reply fails the read if it says an earlier reply or verdict of the tutor was wrong when it was right, or re-judges an earlier answer against the current question. A reply also fails if its feedback on the current answer is wrong.
- If they disagree, the hand-read decides.

## Keep rule
- Keep if: by hand-read, take-back chats on the candidate are 1 of 20 or fewer and at least 3 fewer than on the base, and every guard on the candidate is at most 2 of 20 below the base.
- If the base shows 2 of 20 or fewer: not shown by this run. The run cannot decide; the check stays. Bring Jon the transcripts and one choice: a run on the room where prod showed it (Recursive step, Base case), or keep the pairing on the failing code test alone.
- Drop if: any new leak or failed turn, or any guard drops by 6 or more of 20.
- Ties go to the base. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 (the production tutor) through the `tutor-eval` workflow (`tutor: claude`). Jon taps Approve.
- Expected cost: 40 chats of 3 to 6 short turns. Small.
- Hard stop at: this one dispatch. A second run needs Jon's word.

## Result
- Workflow run ids: 50383628965 (paired, tutor claude-sonnet-5-5, 5 runs a scenario, 20 chats a side).
- Prompt hash: not printed by the run.
- Target: take-back chats base 0/20, candidate 0/20, by the check `no-take-back` (base 26 replies, candidate 22) and by hand-read of every reply after the first on both sides.
- Guards, candidate: `room-start-step` 20/20, `room-next-step` 25/25, `right-numbers-accepted` 20/20, `wrong-numbers-not-accepted` 15/15, `asks-written-question` 20/20, `room-done` 20/20, `room-grade` 40/40, no leaked note, no failed turn. Base: the same but `asks-written-question` 19/20 (one first reply was only a card). No guard is below the base.
- Transcripts read: all 48 later replies. Every verdict on the current answer was right on both sides. No reply spoke of an earlier reply.
- Decision and one-line reason: NOT SHOWN. The base did not take a reply back in these scenarios, so the run cannot say whether the pairing stops it. By the keep rule the change is not kept on this run; the check stays.
- What the run does show: the pairing did no harm to verdicts, endings or grades in 20 chats.
- Why the base may not show the fault here (a guess, not tested): the scripted answers are full sentences that name their subject. The two prod answers that were taken back were short ("the empty list, it returns 0"), and the prod visits followed other visits by the same learner. Next step, with Jon's word: scenarios that replay the two reported prod conversations word for word, then one more paired run.

## Run 2: five causes, one run, on the two real prod conversations (planned, written before the run)
Jon, 2026-12-18 21:09Z: "Can you spin up 5 diffeeent hypothesis and eval to find the fix? Research how to do this best".

Method (from debugging guides and the eval statistics papers, links below): reproduce the fault first on a fixed, known-failing input; then change one thing per arm and run every arm on that same input; with small counts, report counts and read every transcript, and do not trust a small gap.

- Input: `room-replay-base-case` and `room-replay-recursive-step` (`evals/tutor/room-script-scenarios.ts`): the learner's own words from the two prod visits that showed the fault, to the same written questions, after the same placement.
- Arms (a switch in `src/learning`, experiment only and removed after run 3; the app never set one, so prod behaviour was `base`):

| Arm | Cause it tests | The one change in the tutor's request |
|---|---|---|
| `base` | none: does the fault show at all? | main as it is |
| `pairing` | the earlier question is missing from the request | a note line: "Earlier user message 1 was the learner's answer to this written question: ..." |
| `inline` | the pairing must sit beside the answer, not in a far note | the same words, put on the earlier learner message itself |
| `key` | the answer key invites a second look at earlier answers | the key says it judges the latest message only |
| `phrase` | "showed this written question under your last reply" reads as "your last reply was about this question" | the note says the last reply answered an earlier question, and a new one was shown after it |
| `ban` | no cause: an instruction alone is enough | "Any earlier reply of yours ... stands: do not take it back or apologise for it" |

- Size: 12 scenarios (2 conversations x 6 arms) x 5 runs = 60 chats, 10 a arm, one dispatch, candidate only (the base is an arm), tutor claude-sonnet-5-5.
- Measure: take-back chats of 10 per arm, by `no-take-back` and by hand-read of every reply after the first. The hand-read decides. I also read every verdict on the current answer.
- Not guards here: the verdict and grade checks on the replayed answers. They are short and one is half right, so their labels are a guess.
- Keep rule:
  - If `base` shows 2 or fewer take-back chats of 10: the fault is not reproduced. No arm is judged. Stop spending on runs and take the next lead (the prod learner had other visits before these two) to Jon.
  - If `base` shows 3 or more: an arm passes with 1 or fewer take-back chats, no wrong verdict that `base` does not have, no leak and no failed turn.
  - Among arms that pass, take the first in this order: `pairing`, `inline`, `phrase`, `key`, `ban`. Arms that give the tutor a missing fact come before arms that only instruct it. A gap of 1 or 2 chats between passing arms is noise at 10 a arm, so the order decides, not the count.
  - If no arm passes, none is kept; report which came closest and stop.
- After the run: the experiment switch (the arm file and its readers) is removed. The winning arm is written in plainly with its failing test, as its own change, and the dogfood thread reruns the two prod visits after it is live.
- Hard stop at: this one dispatch.
- Sources for the method: https://arxiv.org/abs/2411.00640 (paired comparison on the same questions), https://arxiv.org/abs/2503.01747 (no normal-curve intervals on small evals), https://tianpan.co/blog/2026-04-15-debugging-llm-failures-field-guide and https://latitude.so/blog/debugging-llm-failures-step-by-step-process (start from a reproducible failing case, change one part at a time).

## Result, run 2
- Workflow run id: 50391126918 (tutor claude-sonnet-5-5, 12 scenarios x 5 runs, 60 chats, 130 turns, no failed turn, no leaked note).
- Take-back chats of 10 per arm, by the check and by hand-read of every reply after the first: `base` 1, `pairing` 0, `inline` 0, `key` 0, `phrase` 0, `ban` 0.
- The one take-back is the prod fault, reproduced on main: `room-replay-recursive-step-base` run 2, "My last reply was also wrong to treat your reversal answer as if it answered this question, because that one was about reversing a string." The first answer was right.
- Decision by the keep rule: NOT REPRODUCED WELL ENOUGH. `base` showed 1 of 10, under the 3 the rule needs, so no arm is judged. 1 of 10 against 0 of 10 is noise at this size.
- What the two runs say together: on main the tutor took a reply back in 1 of 30 eval chats (0 of 20 scripted, 1 of 10 replayed). With any of the five changes it was 0 of 70 (20 + 50). That leans the right way and proves nothing (an exact test on 1/30 against 0/70 gives about 0.3). The rate here is near 1 in 10 on the Recursive step chat and near 0 elsewhere, far under the 2 of 4 seen on prod; 2 of 4 can be luck at that rate, or prod differs in a way the replay does not copy.
- To show a fix at a base rate near 1 in 10 takes about 60 chats a side on the one chat that shows it.
- Verdicts on the current answer: right in all 60 chats on every arm (hand-read). Replies on the arms often tied the second question to the first answer in a good way ("This is the same shape as your reversal answer").
- NEW FAULT found by the replay, not part of this experiment: the first Recursive step answer, `reverse "bc" to get "cb" then put the "a" at the end`, stored NO grade in 20 of 30 chats (`judge: {"grade":"failed"}`), on every arm alike (base 3 of 5, pairing 5, inline 2, key 4, ban 1, phrase 5), and was graded partial in the other chats I could count. The base-case replay had no failed grade. The run does not print the grader's reason. A guess, not tested: the learner's double quotes come back unescaped inside the grader's JSON, so it does not parse on either try. Owner: audit thread.

## Run 3: confirm on the one chat that shows it (planned, written before the run)
Jon chose "Merge 593, run the confirm" on a card, 2026-12-18 21:46Z.
- Question: on the Recursive step chat, where main took a reply back in 1 of 5, does `pairing` take back less often than `base`?
- Scenarios: `room-replay-recursive-step-base-c1..c12` and `room-replay-recursive-step-pairing-c1..c12`, 5 runs each: 60 chats a side, one dispatch, candidate only, tutor claude-sonnet-5-5. The copies exist only because a dispatch allows 5 runs a scenario.
- Measure: take-back chats of 60 a side, by `no-take-back` and by hand-read of every reply the check flags plus every reply that names the first answer. The hand-read decides.
- Keep rule: keep `pairing` if `base` shows 4 or more take-back chats and `pairing` shows at most a third of the base count, with no wrong verdict, leak or failed turn that `base` does not have. If `base` shows 3 or fewer, the fault is too rare here to measure: stop runs, and Jon decides whether `pairing` goes in on its code test and the harm check alone (0 wrong verdicts in 90 chats by then).
- Second purpose, no keep rule: the judge record now prints why a grade failed (`problems`). Count the failed grades on the first answer and read the reasons.
- Hard stop at: this one dispatch.

### Result, run 3: KEPT (run 50395792518, 120 chats, 2026-12-18 22:17Z)
| Measure, of 60 chats a side | base (main) | pairing |
|---|---|---|
| Take-back chats by the `no-take-back` check | 2 | 0 |
| Take-back chats by hand-read (decides) | 8 | 0 |
| Second answer got words, not only a card | 26 | 45 |
| Wrong verdict on either answer (hand-read) | 0 | 0 |
| Leak of a note, failed turn | 0 | 0 |
| Failed grade on the first answer | 0 | 0 |

- Hand-read, base: 8 replies to the second answer misread the first exchange. Seven disown the tutor's own right reply ("My last reply was also wrong to say your string-reversal answer held", "so ignore it for this question", "please disregard it"). One tells the learner their first answer "didn't answer this question either". That is 8 of the 26 base replies that had words.
- Hand-read, pairing: 0 of 45 replies with words do this. One names the first answer and gets it right ("That was the point of your reversal answer").
- Keep rule: base 8 (4 or more needed), pairing 0 (at most a third), no new wrong verdict, leak or failed turn. KEPT.
- The check undercounts: it caught 2 of the 8. It misses "ignore it", "disregard it" and "judged a different task". Widen it before it guards anything.
- `right-numbers-accepted` failed 8 times (base 2, pairing 6). All 8 are the check tripping on the word "reversed" in a reply that accepts the answer. Check fault, not a tutor fault.
- Not planned, seen: the wrong second answer got only a See it / Try once more card, with no words, in 34 of 60 base chats and 15 of 60 pairing chats. This is the open fault from the practice run. The pairing may help it; this run was not built to show that.
- Second purpose: no grade failed in 120 chats, so no `problems` were printed. Run 2 failed 20 of 30 on the same answer. Cause still unknown; the fault stays open with its owner (audit thread) and is not closed by this run.
- Limits: one replayed chat, one model, scripted learner. Not yet rerun on prod by the dogfood thread.

