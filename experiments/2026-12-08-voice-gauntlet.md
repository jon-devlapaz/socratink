# Does a spoken five-listener run beat the same questions typed?

Date: 2026-12-08 | Owner: Jon (agent wrote it) | Status: planned

Design and reviews: the dialogue room doc and two adversarial reviews (both REVISE, all fixes taken). This file is the bar, set before any gauntlet code.

## Question
Does a spoken run of five listeners (child, friend, student, colleague, expert) on a due room beat the same five questions typed, at the next unaided later check?

## Change
One thing: the questions are spoken and answered by voice. The typed arm gets the same five questions, the same grader and the same "teach and go on" after a miss. The gauntlet ships behind a flag that is off in production until this decides.

## Base and candidate
- Base: typed five-listener run
- Candidate: spoken five-listener run (browser speech recognition in, browser speech synthesis out)
- Commit at pre-registration: this file's commit

## Base score now
Before any run, read Jon's dogfood result for 2026-12-08 to 12-21: the share of helped rooms right at the 1-day check, and days active. If that share is 90% or more, there is no room to show a gain: stop here.

## Scenarios and runs
- Rooms: due rooms on Jon's own maps, from 2026-12-22. Code assigns each due room to spoken or typed by coin. Jon does not choose.
- Guards: no change to the tutor prompt; runs write no map checks and do not change map levels; runs report on their own line in `pnpm north-star`.
- Runs: until 20 later checks a side, or the end date, whichever is first.

## Measures
- Deciding measure: the share of run rooms right at their next unaided later check, spoken vs typed. This is a proxy: the north star counts only the first later try.
- Grader (gate before any verdict is shown): scored per key point on a blind, held-out set of 30 or more answers with 10 or more misses. Two raters: Jon marks from the transcript before he sees the grader, and a second model marks blind. Prompt tuning uses a separate set.
- Voice: on 20 answers with names and terms, through the app's own dictation path on iPhone and Mac, the raw and corrected transcripts get the same verdict.
- Teaches: a point missed in a run is right, unaided, at the next later-day run.
- Wants it: in weeks 2 and 3, the share of days with a due room on which Jon starts a run.
- If they disagree: the deciding measure decides, unless a guard or kill line below is hit.

## Keep rule
- Keep if: spoken is right at the later check at least 3 of 20 more often than typed, AND the grader agrees on 90% of points with at most 1 wrong fail in 20 right answers, AND voice gives the same verdict in 18 of 20, AND missed points are right at the next run in at least half of 10 or more cases, AND Jon starts a run on at least half the due days.
- Drop if: grader agreement under 80% of points; spoken worse than typed by 3 of 10 at the 7-day harm check; two logged notes that a run felt like an exam; or any run changes a map level.
- Ties go to typed. A gap smaller than the keep rule is noise. A drop means "not shown", not "typed is better".

## Before any code
- No-code voice test, on or after 2026-12-22 (or only once every room its questions touch has had its 1-day check). Four rooms, order A B B A (sudden death, then teach and go on). One framing: you teach a friend. An agent writes questions and key points to a sealed file Jon does not open before marking. Its recordings seed the grader's tuning set, not its test set.
- Write, before that test, what result drops the feature: Jon does not want to run it again the next day on 3 of 4 rooms.

## Spend cap
- Provider and model: the conversation's own model for key-point grading (learner text stays with it, per `src/server/skill-map-judge.ts`); a second model for the blind second rater on the grader set
- Expected cost: under $2 for grader sets (an estimate)
- Hard stop at: $5 for this experiment
- End date: 2027-02-01

## Amendment 1 (2026-12-08, Jon's word, before any run)
- Run rule changes from "teach and go on" to grind and climb (gauntlet.ts, removed with the library 2026-12-31). A run opens with the listener beaten longest ago, then climbs from the first listener not yet beaten. A miss gets Teach, then one new question from another angle (PEDAGOGY.md rule 3). That answer is help and never beats a listener (rule 5). A missed returner loses its pass and the run goes on. A miss in the climb ends the run. Both arms use this rule.
- A basic page ships to production now at `/gauntlet`, reachable by URL only, on one hand-written topic outside the dogfood maps (opportunity cost). It keeps progress in the browser and writes nothing to the database, maps or `pnpm north-star`. This is Jon trying the feature, not an arm of this experiment: its answers count for nothing above. The flag line in Change applies to gauntlet runs on map rooms, which still wait for 2026-12-22.

## Amendment 2 (2026-12-08, Jon's ask, before any run)
- Your maps links to the gauntlet on opportunity cost, so it is no longer reachable by URL only. Nothing else in Amendment 1 changes: the agent loop topic stays URL-only, and runs still count for nothing above.

## Amendment 3 (2026-12-08, Jon's word, before any run of this experiment)
- Every named map room gets a gauntlet, and a room turns gold in that browser when all five listeners are beaten with passes at least 12 hours apart (`isGold`, gauntlet.ts). Jon chose to ship this during the 12-08 to 12-21 freeze.
- A room's gauntlet opens only after its 1-day check: some answer at least 12 hours after the room's first (`answeredOnLaterDay`, skill-map-view.ts). So no gauntlet practice lands before the check the dogfood counts (line 19), and the dogfood score stays as pre-registered.
- The model writes each listener when it first asks (gauntlet-writer.ts). Their quality is tested first in experiments/2026-12-08-gauntlet-questions.md; the room gauntlet merges only if that keep rule holds.
- Runs still write no map checks, levels or north-star events, and count for nothing in this experiment.
- Outcome (2026-12-08): the question test was dropped (experiments/2026-12-08-gauntlet-questions-2.md), so room gauntlets did not ship. Jon chose "Cut to link and gold": only the Your maps link and gold on the hand-written topic shipped.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: typed x/n, spoken x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
