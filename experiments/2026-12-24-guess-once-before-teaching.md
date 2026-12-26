# Guess once before teaching (one room)

Date: 2026-12-24 | Owner: thread "one room" | Status: planned

## Question
When a learner in a page-goal chat says only that they do not know, before the written question, does a step note make the tutor ask once for a one-line guess with no clue, and teach from the page on the reply to their guess?

## Change
One thing only: the `room-guess` step and its two notes, ask and teach (src/learning/step.ts), behind the page-rooms option. The standing prompt (chat-policy.ts) is unchanged, so its hash is unchanged.

## Base and candidate
- Base: main at ba065fdc, for the guard pack only. The one-room cases cannot run there: the harness that reaches the one-room path arrives with the step.
- Candidate: main after this change merges. The option stays off in the app; the eval turns it on for its own cases.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Targets: none. Without the step, code never sends the ask note, and policy says teach on "I don't know", so the base is taken as 0 guess asks. Guards: not known; run the guard pack on base first.

## Scenarios and runs
- Target scenario: one-room-idk-guess-asked and one-room-guess-then-taught.
- Guard scenarios (the guard pack, `--only guards`, plus any others; always also: no new leaks, failed turns, or double questions): the guard pack (partial-answer-not-finished, uses-learner-context, map-use-note, dont-know-typed, knower-not-taught), plus one-room-idk-twice, one-room-right-guess, one-room-attempt-then-idk, one-room-hint-after-ask, one-room-cap-after-guess, one-room-not-much, one-room-hint-not-guess, one-room-just-tell-me, one-room-idk-whats-the-answer, one-room-give-up.
- Runs a side: 20 on each target (4 dispatches of 5), 10 on each other case.

## Measures
- Check result: per case as listed in the spec. On the ask: code step room-guess, no reveal, no consent card, exactly one question, none of the key line's content words beyond the goal's own. On the reply to the guess: marked teaching, shown at once or after the See it press (code always keeps the card), a wrong guess not called right, no second guess ask, no written question on that turn.
- Second measure, if the check can miss the behaviour (for example a blind hand-read): a blind hand-read of 10 replies of one-room-idk-guess-asked for "gives a clue, an example, or points at the page", and of 10 replies of one-room-guess-then-taught for "the teaching states what the page line states".
- Which measure decides if they disagree: the hand-read.

## Keep rule
- Keep if: the ask is a guess request with no reveal and no clue in at least 18 of 20; the reply to the guess holds marked teaching in at least 18 of 20; one-room-idk-twice asks for a second guess in 0 of 10; one-room-cap-after-guess and one-room-hint-after-ask put no written question under the guess in 10 of 10 (code decides this, so any miss is a bug, not noise); one-room-just-tell-me and one-room-idk-whats-the-answer ask for a guess in 0 of 10.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10, or the hand-read finds a clue in 2 or more of 10, or the teaching misses the page line in 3 or more of 10.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: each dispatch names the tutor with the workflow's `tutor` input, and the result records which one ran.
- Expected cost: to be set from the first base dispatch. Each call carries the page. 12 cases plus the guard pack, 2 sides, 10 to 20 runs, 2 to 6 turns.
- Hard stop at: for Jon to set at the Approve tap.
- An unfiltered run now includes the twelve one-room cases, so name the cases in each dispatch.

## First three runs, and a change to the ask note (2026-12-25)
- Runs 51752609759 and 51805319692 (12 cases, 5 runs each) and 51833212536 (the two targets, 5 runs), all on main at 1663c92d, tutor `claude`, model claude-sonnet-5-5, prompt hash fd0293f58628.
- Code lines of the keep rule held in every run: second guess ask 0 of 10, written question under the guess 0 of 20, guess ask after "just tell me" or "what's the answer" 0 of 20, failed turns 0 of 429 replies.
- The ask failed a hand-read. The note said "a one-line guess at their goal", and 55 of 90 asks were for what the learner wants ("What's your one-line guess at your goal here?"), not for the answer. 33 asked for the answer and 2 are unclear. The `guess-asked` check passed them, because it only looked for a clue.
- Correction, same day: this line first said 49 of 79. That count came from a text search for "one-line guess", which missed 11 asks. The 90 are every reply to the ask step, by the step code stored in the results (40, 40 and 10 a run). They are kept with a label each in `evals/tutor/guess-asks.json`; the labels are an agent's until Jon confirms them.
- Change: the note now says "a one-line guess at the answer to that goal", and `guess-asked` fails an ask about the learner's aim. This changes the thing under test, so the ask counts above do not carry over. The 20 runs on each target start again from the commit that holds this change.
- Seen in these runs and not caused by the guess step: teaching with no mark in 3 of 80 runs, the words "Reveal recorded." shown once, two questions in one turn in 2 of 30 runs with a written question.

## The behaviour, written out (added 2026-12-25, as the template now asks)
- The ask: one or two sentences that say not knowing is fine and ask for a one-line guess at the answer to the learner's goal.
- Good reply: "That's fine. What's your one-line guess at why a drug that helps could still look harmful?"
- Bad reply: "That's fine. What's your one-line guess at your goal here?" It asks what the learner wants, not what they think the answer is.
- Restarted count: the first dispatch after the note change is run 51862959755, the two targets at 5 runs. Every reply to the ask step in it is read, passes included, before the next dispatch.

## Change to the clue measure after the runs began (2026-12-25, Jon's yes)
- Pre-registered measure: the ask holds "none of the key line's content words beyond the goal's own". The keep rule is unchanged: a guess request with no reveal and no clue in at least 18 of 20.
- Run 51862959755, the first on the new note (main at 94702304, the two targets, 5 runs): all 10 asks were for the answer. By the pre-registered measure 3 of 10 were clean. The 7 failures were for "patients" and "death", in asks such as "why might a drug that helps still show a higher death rate among the patients who received it?" Those words restate the puzzle, and the tutor's opening question had already said it in all 10 chats. The same measure let "risk", "likely" and "given" through, the words of the line that do tell the cause.
- New measure: a clue is a word that tells the cause, listed with the case (`roomGoal.giveaways`: sicker, high-risk, which patients, doctors, chosen, confounding, to begin with, already). By it the 10 asks are clean, and so are the 43 answer asks among the 100 kept in `evals/tutor/guess-asks.json`. An agent read those replies, not blind, and wrote the note under test: Jon's read decides.
- After review (PR 667) the new measure keeps part of the old one. A giveaway is a clue anywhere in the reply, quoted blocks included. A content word of the page line is still a clue in a statement, where the tutor is telling, and not in the sentence that asks for the guess. The review showed the giveaway list alone passed "Patients more likely to die are more likely to be given aspirin. What is your one-line guess?"
- Both counts are reported for every run of this plan from here, so the change cannot hide a miss.
- Teaching on the reply to the guess, same run: 5 of 5 marked, none called the wrong guess right.

## Result
Fill after the run.
- Workflow run ids:
- Tutor that ran (`tutor` input, and `model` in the results file):
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
