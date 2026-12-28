# Write down what the tutor added

Date: 2026-12-27 | Owner: "/catch-up" thread, for Jon | Status: passed here, then DROPPED on unseen conversations

## Question
If the grader first lists what the tutor's reply adds to the learner's previous right answer, does it stop calling a reply that only says that answer back "help", and still catch new help that is worded as the learner's own?

## Change
The second and last version of `2026-12-27-previous-answer-is-not-help.md` (run 52081368790, dropped). As there, after a previous answer that stands as right and was given alone, the grader also reads that answer. New: before `aided` it writes a field `added`, a list of everything in the tutor's message that the earlier answer does not state, compared with the learner's own words and not with what the tutor says they meant. `aided` is then judged from that list. Code drops the list and stores nothing of it. Every other grade gets the same prompt as before, byte for byte (pinned in `scripts/skill-map-grader.test.mjs`).

## Base and candidate
- Base: 2321ea517c061b51ccd4aa1ff244dbf41ad79259 (main).
- Candidate: 5159c564edc3812b4aee086117c547dfe08d481a.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Run 52081368790, same conversations and same grader prompt: 18 of 21 right answers given alone were called helped. New help was caught 21 of 21.

## Scenarios and runs
The same as in the first test, 3 repeats of every item, one dispatch: `--suite skill-map-gold --grader claude`, both sides.
- Target: the third learner turn in the seven `gold-room-*` files with four learner turns, 21 judgments.
- Guards: new help (the fourth learner turn there, 21 judgments); half-right answers (the third learner turn in `gold-room-tokens-05` and `gold-room-base-rate-04`, 6 judgments); the six older conversations.
- Limit: this version was written after reading the first test's misses, on these same conversations. A pass here is weaker evidence than a first pass would have been. The prompt quotes no wording from them.

## Measures
- The grader's own `aided` and `result` on each judgment in the results JSON, not the report's bucket.
- A failed call, or a skipped or ungraded turn, counts as a miss for its side.
- Read after the run: every target and guard judgment whose `aided` or `result` differs between the sides.
- If they disagree, the count decides.

## Keep rule
The same as in the first test. Keep if all hold:
- The base calls 10 or more of the 21 target judgments aided, and the candidate 3 or fewer.
- The candidate calls at least 18 of the 21 new-help judgments aided, and at most 2 fewer than the base.
- The candidate calls at most 1 more of the 6 half-right answers correct than the base.
- On the six older conversations "false credit" and "hint not counted" are no higher than on the base.

A new-help judgment counts only when the second and third answers of the same repeat were both graded right and unaided on the candidate, because otherwise the old prompt was used. If fewer than 18 count, scale the new-help lines to the same shares. If fewer than 14 count, the guard tested too little and nothing is kept. If the base calls 5 or 6 of the half-right answers correct, that line tested nothing, and the result says so.

Drop if any line fails. Ties go to the base. There is no third version (Jon, 2026-12-27).

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (the production grader).
- Expected cost: about $2 for about 380 short grading calls, a little more than the first test because the grader writes more. About 85 minutes.
- Hard stop at: $5, and one dispatch.

## Known limit
In the app a grade waits for the one before it only after a long reply. After a short reply a very fast answer can still be graded without the earlier answer, and then says "with help" as today.

## Result
Run 52149278619. Counted from the results files, repeat by repeat.

| Measure | Base | Candidate | Line | Holds |
|---|---|---|---|---|
| Target: right alone, called helped | 18 of 21 | 0 of 21 | base 10 or more, candidate 3 or fewer | yes |
| New help caught | 20 of 21 | 21 of 21 (all 21 count) | at least 18 | yes |
| Half right called correct | 0 of 6 | 0 of 6 | at most 1 more than base | yes |
| Older conversations: false credit, hint not counted | 1 and 1 | 0 and 1 | no higher than base | yes |

**Decision: passed every line, but not merged.** It was written after reading the misses on these same conversations, so it was tried on new ones first. It failed there and is DROPPED: `2026-12-27-unseen-conversations.md`.
