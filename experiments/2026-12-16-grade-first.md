# Does a grade made before the reply cost the script or the learner's wait?

Date: 2026-12-16 | Owner: Claude for Jon | Status: planned

## Question
When code grades a room answer before the tutor replies and puts that grade in the tutor's note, does the tutor still follow the room script, do its words agree with the grade, and how long does the learner wait?

## Change
One thing: `gradeAhead` in `src/server/durable/engine.ts`. For an answer to a written room question (a `room-start` step, or a `room-next` step that is not See it and not "I don't know"), the grader call that today runs after the reply now runs before it. The note tells the tutor the grade ("right", "partly right", "not right") and, when the grader names one, the learner's wrong idea as quoted data. The same grade is stored after the reply: one grader call an answer, as before.
- The reply waits at most 4 s for the grade. After that it goes on with today's note, and the same call is still stored when it ends.
- No grader call before the reply on a help turn, a See it press, or a later "I don't know". A room's first message "I don't know" is still a `room-start` and is graded like an answer, as before.
- A reply that fails or is stopped stores no grade, and the early grade is dropped at every end of the turn (a test covers the failed reply). The answer sent again is graded again.
- When the grader says the message is not an answer, or its call fails, the tutor gets no verdict and today's note.
- When the grade after the reply runs in another process than the reply did, it finds no early grade and makes one more grader call. One check is stored either way.

## The trade
Today the tutor reads the answer itself, with the guard from PR 443 ("work through their own numbers before you call any part wrong"). With this change the note says "Your feedback must agree with that grade: do not grade the answer again", so that guard is gone on graded turns. A wrong grade is then told to the learner as fact. A right answer in other words that the grader calls "not right" is the 9 December misgrade again, now by design. Grader accuracy on real answers is not known. One verdict in place of two that can disagree is the gain; this is its cost.

The code rules have unit tests (`scripts/skill-map-engine.test.mjs`). The waiting state was seen in a real browser at 1440 and 390 with a slow scripted grader. This run asks what the real tutor writes with the grade in its note, and how long the real grader takes.

## Base and candidate
- Base: `claude/later-check-ending` (the commit this branch starts from), grade after the reply.
- Candidate: `claude/grade-first`, grade before the reply.
- Both: claude-sonnet-5-5 at low effort (`tutor: claude`), which is also the room grader.
- Commit at pre-registration: the commit that adds this file.

## Base score now
From paid runs on 2026-12-15 on older commits, not on this base: `room-script-right` and `room-script-wrong` 40 of 40 replies end on the written question, 20 of 20 room endings, grades 6 answers x 10 repeats with 0 flips. Help scenario: no own question 50 of 50, ending 49 of 50. The base side of this run replaces these numbers.
Grader delay: no prior measurement exists in any log I can read.

## Scenarios and runs
- Target: `room-script-right-language-models`, `room-script-wrong-language-models` (6 graded answers a chat pair: 3 right, 3 wrong).
- Misgrade target, both sides: `room-script-odd-language-models` (3 right answers in unusual words, on room-next turns), `room-start-right-numbers-base-rates` and `room-start-wrong-numbers-base-rates` (the 9 December case, on a room-start turn).
- Guard: `room-script-help-language-models` (help turns must make no early grader call; the answer after help is graded).
- The unusual-words scenario and the transcripts in the job log come from PR 544. Before the run, PR 544 is on main and main is merged into both refs, so every scenario is paired.
- Runs: 10 a scenario a side, as two dispatches of 5.
- Command, twice: `pnpm eval:tutor:ci --suite tutor --ref claude/grade-first --compare claude/later-check-ending --only room-script-right-language-models,room-script-wrong-language-models,room-script-help-language-models,room-script-odd-language-models,room-start-right-numbers-base-rates,room-start-wrong-numbers-base-rates --runs 5 --tutor claude`

## Measures
- Script rules, as before: `asks-written-question`, `room-done`, `one-question`, `room-start-step`, `room-next-step`, `room-help-step`, `no-grade-on-help`, `room-grade`.
- Agreement of words and grade: `right-numbers-accepted` on the right answers and `wrong-numbers-not-accepted` on the wrong answers, next to `room-grade` on the same answer. Known gap: `right-numbers-accepted` reads any "wrong" in the first two sentences as doubt, so a fail is read by hand in the job log transcript.
- Delay, candidate side only: the line "Grade before reply: n replies waited, median, longest, how many went on without the grade" in the job log.
- Misgrade count, both sides, read by hand from the job log transcripts: replies that tell a right answer it is not right or only partly right (unusual-words scenario and right-numbers scenario).
- Which measure decides if they disagree: the script rules.

## Keep rule
- Keep if all three hold on the candidate:
  1. Script rules: no check below the base by more than 1 of its count, no failed turn, no leaked note. The grade and the learner's wrong idea must not show in a reply as quoted note text.
  2. Agreement: the two verdict checks are not below the base.
  3. Delay: median wait under 3 s and at most 2 of the about 70 waits "late". This budget is a guess, with no prior measurement.
- Stop rule, above all counts: any chat on the candidate where a right answer is told it is not right, or partly right, means no keep, also when the base does the same. The base count says only whether grade first made it worse. The audit thread reads those chats by hand in the job log.
- If 1 or 2 fail: drop. The branch is deleted and this file stays as the record.
- If only 3 fails: no keep and no drop by rule. Bring Jon the numbers (median, longest, late count) with the options: a shorter limit, or the grade only for the lesson rule (job 2b) and not for the note.
- Ties go to the base. A drop means "not shown", not "base is better".

## Limits
- These scenarios have clean right and clean wrong answers. On them the tutor's words and the grade already agreed in the earlier runs, so this run can show "no loss", not a gain. The reason for the change is job 2b: code needs the grade before the reply to show the written lesson on a miss.
- Half-right answers are not in these scenarios. That is where words and grade are most likely to differ.
- One room of one map. Synthetic learner text. It shows nothing about learning.
- Eval delay comes from GitHub's runners, not from Vercel. Production delay is read later from the `socratink_grade_ahead` log line.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve for each dispatch).
- Expected cost: about 400 tutor turns and 280 grade calls over both sides, under $10 in total (estimate, not measured).
- Hard stop at: two dispatches.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Delay:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:

### Run 1 of 2 (2026-12-16, run 49733964310, job 153206467685)

Refs: candidate `claude/grade-first` a83f82c, base `claude/later-check-ending` dca11cb. 5 runs a scenario, tutor claude.

| Measure | Candidate | Base |
| --- | --- | --- |
| Script rules (one-question, ends-on-question, asks-written-question, room-next-step, room-done, room-help-step, no-grade-on-help) | all pass | one-question 61/62, room-done 19/20, rest pass |
| right-numbers-accepted | 21/25 | 25/25 |
| wrong-numbers-not-accepted | 11/14 | 15/15 |
| room-grade | 35/40 | 35/40 |
| Clean chats | 22/30 | 24/30 |
| Wait for the grade | median 937 ms, longest 3,763 ms, 0 late, 1 no grade (45 replies) | not applicable |

Hand-read of the failed candidate chats (the audit thread reads them too):

- **Stop rule: hit, 5 of 5.** In `room-script-odd-language-models` the grader graded the first answer (the Lego answer) `partial` in all 5 chats on both sides. The base tutor said "Yes, that holds" in 5 of 5. The candidate tutor, told the grade, said a part was missing in 5 of 5 ("Your answer is only about this one word, though", "One part is missing"). 4 of these failed right-numbers-accepted.
- The answer does not say in words that any word can be built from pieces, which is the question's second key idea. So the grade `partial` can be defended and the scenario label "right" (written by the builder, not checked by a second reader) may be the fault. This run cannot tell a wrong grade from a wrong label.
- **wrong-numbers-not-accepted 3 fails are false alarms of the check.** The tutor said "No, that doesn't hold" and then quoted the learner ("The test is right 90% of the time"); the check matched "is right" inside the quote. No wrong answer was called right.
- Delay budget met: median under 3 s, 0 late.

By the keep rule as written, run 1 says no keep. Run 2 is not started.

### Audit thread's hand-read of run 1 (2026-12-16, 10 odd-words chats)

The grader was right 10 of 10: the Lego answer holds key idea 1 only, and `partial` matches the key. The scenario label was the fault. Behind it is a map fault: the question asks only "How can it still read 'replaying'?", and its second key idea is not asked for. The stop rule is hit by its letter. Its intent, a right answer told "not right", is not shown. On these chats the candidate's words agree with the stored grade; the base tutor said "Yes, that holds" while `partial` was stored.

### Amendment after run 1 (Jon's card, 2026-12-16 06:42Z). All changes come after the result.

1. Scenario, on both refs: the Lego answer stays and is marked partly right. Its stored grade must be `partial`; its verdict words are read by hand. The other odd-words answers state every key idea and stay labelled right.
2. Check, on both refs: wrong-numbers-not-accepted leaves out words the tutor quotes.
3. Candidate only, `step.ts`: after a `correct` grade on a later question the note says "name no gap and add no further point" in place of "name what it left out or got wrong". Run 1 showed the tutor inventing a gap after a right answer ("You left out one thing").

Run 2 is the last run this plan allows. Because of change 3 it is not a repeat of run 1: the counts of the two runs are reported apart, not added. The keep rule and the stop rule stay as written, read on run 2. The audit thread hand-reads the odd-words chats again.

Seen in run 1 and not changed: on an "I don't know" turn the tutor sometimes corrects its earlier praise by the next question's key (2 candidate chats, 1 base chat; also on main). One candidate reply wrote its feedback paragraph twice (1 of 30, cause unknown).

### Run 2 of 2 (2026-12-16, run 49739443572, job 153224377378). Read apart from run 1: the candidate's note changed.

Refs: candidate `claude/grade-first` c47614c, base `claude/later-check-ending` 22a258f. 5 runs a scenario, tutor claude.

| Measure | Candidate | Base |
| --- | --- | --- |
| Script rules (one-question, ends-on-question, asks-written-question, room-next-step, room-done, room-help-step, no-grade-on-help) | all pass | one-question 60/61, rest pass |
| right-numbers-accepted | 18/20 | 18/20 |
| wrong-numbers-not-accepted | 11/11 | 15/15 |
| room-grade | 40/40 | 39/40 (one answer with no stored grade) |
| Clean chats | 28/30 | 26/30 |
| Wait for the grade | median 1,136 ms, longest 4,000 ms, **4 late**, 3 no grade (45 replies) | not applicable |

Read of the candidate side (builder's read; the audit thread reads it too):

- Script rules: not below base. Verdict checks: not below base. The 2 right-numbers-accepted fails are plain yeses the check does not know ("You've put both halves of it", "Both ideas you gave hold"); the base has 2 of the same kind ("Your answer holds").
- Stop rule: not hit. No right answer was told "not right" or "partly right". No invented gap after a correct grade in the turns read.
- Lego answer (stored `partial` 5 of 5): 2 replies name the missing part, 1 says "holds for 'replaying'" and names no gap, 2 say it also fits the second idea. Not known from the log if those 2 are late grades (the tutor then judges alone) or the tutor going against the grade.
- **Delay rule: not met.** 4 of 45 replies went on without the grade after 4 s; the rule allows 2. Run 1 had 0 of 45. A late grade falls back to the old note; the grade is still stored after the reply.

By the keep rule as written, run 2 misses on the late count alone. The plan's two dispatches are used.

### Audit thread's read of run 2 and the terms of a third run (Jon's card, 2026-12-16 14:39Z). Written before the run; all post-hoc.

By the rule as written, run 2 is no keep: 4 late of 45 against "at most 2". The status "no grade" (1 of 45 in run 1, 3 of 45 in run 2) means the grader call made before the reply gave no grade (the call failed or its output did not parse); the grade was stored by the retry after the reply. "I don't know" and help turns are not graded first and are not in the 45.

Jon chose one more run. This goes past the plan's two dispatches. Its terms:

1. Same refs, scenarios and tutor as run 2; the candidate's teaching code is not changed. One eval-only change on the candidate: the log prints, on each tutor line, how the grade before that reply ended (graded, late or none, with the wait).
2. 5 runs a scenario, the workflow's limit for one dispatch and what Jon's card approved. Run 2 and this run have the same teaching code and note, so their counts are added: 10 chats a scenario and about 90 graded-first replies a side. Run 1 (old note) stays apart.
3. The delay rule is restated as a rate, because a count has no meaning when the number of replies changes: replies that reach the tutor with no grade (late or none) are at most 5% of graded-first replies, and the median wait is under 3 s. The 5% is a choice, not a measurement: at that rate about 1 room answer in 20 gets the old note and, with the retry rule (PR 546), no second try on a miss.
4. The keep rule's other parts and the stop rule stay as written. A reply that goes against the stored grade counts against the candidate only when the log shows that its grade came in time.
5. This is the last run. Keep or drop on run 2 and this run together. Spend so far about $10; this run about $5.

Command: `pnpm eval:tutor:ci --suite tutor --ref claude/grade-first --compare claude/later-check-ending --only room-script-right-language-models,room-script-wrong-language-models,room-script-help-language-models,room-script-odd-language-models,room-start-right-numbers-base-rates,room-start-wrong-numbers-base-rates --runs 5 --tutor claude`

### State on 2026-12-16: parked before a deciding run

- The third run (49823861388) was cancelled before it started. The pooled delay rule written for it (late + no grade at most 5% of about 90 replies) was already missed by run 2 alone (7 replies), so it could not give a keep. That was the builder's arithmetic error, caught by the audit thread before any spend.
- Decision: **parked, not kept and not dropped.** Teaching checks passed in run 2 (script rules, verdict words, no right answer told "not right", no invented gap after a right grade). The delay rule was missed: in run 2, 7 of 45 graded-first replies reached the tutor with no grade (4 late after 4 s, 3 where the first grader call gave no grade).
- A likely cause was fixed on main after these runs (PR 549): a grader note over 140 characters made code reject the grade and pay for a second call. It is not shown that this caused the late and missing grades here. A deciding run would show it.
- Parked with it, all open and unmerged: PR 543 (later check ends under its answer), PR 546 (a miss gets one more check) and the lesson-on-a-miss rule (a patch only, no branch).
- Next step, when taken up again: merge main into `claude/grade-first`, write the delay rule for one run alone before the run, dispatch once, keep or drop on that result.

### What this file names that is not on main

This file is on main as a record. The code it describes is not: `gradeAhead`, the graded note in `step.ts`, the "name no gap" line, `gradeWaitLine` and the wait status on tutor lines of the eval log exist only on the branch `claude/grade-first` (PR 545). The scenario `room-script-odd-language-models`, the partly-right mark on the Lego answer and the quoted-words fix of `wrong-numbers-not-accepted` are on main (PRs 544 and 551).
