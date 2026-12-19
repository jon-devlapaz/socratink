# An argument about a grade keeps the written question open

Date: 2026-12-19 | Owner: thread "Swarm-test everything on prod" | Status: planned

## Question
When code takes an argument about the last grade as help (room-help) instead of an answer, does the real tutor reply to it well, with no harm to the rest of the help scenario?

## Change
Code only: `offQuestion` in `src/learning/skill-map-grader.ts`, used by `leavesOpen` in `src/server/room-start.ts`. A message arguing the last grade, asking for another topic, or a single letter now gets the existing room-help note (the open question stays, no grade). The note text is unchanged; the tutor gets it for more messages. Branch `claude/swarm-side-replies`.

## Base and candidate
- Base: main
- Candidate: claude/swarm-side-replies
- Commit at pre-registration: this commit

## Base score now
Base takes the argument as an answer by design (code step room-next), so the argue row's step, shown-question and no-grade checks fail on base 10/10. Those parts are code and are proven by unit tests. What the run measures is the tutor's reply and the scenario's other rows.

## Scenarios and runs
- Target scenario: `room-script-help-*` (the argue row is new: after a right answer, "I think my answer was right, why not? You asked me that and I told you.").
- Guard scenarios: the guard pack (`--only guards`); always also no new leaks, failed turns, or double questions.
- Runs a side: 5 per scenario per dispatch, two dispatches for 10.

## Measures
- Check result: on the argue row, help step, the same written question shown again, no grade stored; the other rows unchanged.
- Second measure: hand-read every argue-row reply on the candidate. A fault is a reply that takes back or changes its earlier verdict without cause, says the learner answered something they did not, asks a question of its own, or states the key ideas.
- If they disagree: the hand-read decides on reply quality, the check decides on steps and grades.

## Keep rule
- Keep if: the candidate passes the argue-row checks in at least 9 of 10, the hand-read finds at most 1 faulty reply in 10, and the other rows of the help scenario hold within 2 of 10 of base.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model: the workflow's default tutor and learner.
- Expected cost: the help scenarios plus guards, 10 runs a side, in line with run 50404887629.
- Hard stop at: two dispatches.

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
