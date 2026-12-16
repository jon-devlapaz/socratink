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
