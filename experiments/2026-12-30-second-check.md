# Must a second marker agree before an answer counts as right?

**Paused 2026-12-31, not run, nothing spent.** Jon chose landing the loop over a stricter marker. 9 of the 30 goals
are written; the marker that is live is unchanged. Pick it up if his real answers show wrong ones marked right.

Date: 2026-12-30 | Owner: Jon | Status: paused, not run

## Question
If a second marker has to agree before an answer to a goal from the learner's own page is marked right, do fewer answers pass that are not right, and what does it cost the right ones?

## Why
Jon, 12-30, after the new marker went live: "id rather it be unfair than generous if that makes sense". He chose this test on a card. A learner does not notice a wrong answer that passed. One marked down is asked again.

The live marker passed 3 of 53 answers that are not right in run 52812543286, and marked 32 of 37 right ones right. Looking back at the saved marks of that run, with a second marker that must agree:

| | Right marked right, of 37 | Not right, but passed, of 53 |
|---|---|---|
| live | 32 | 3 |
| live, then Jev agrees | 30 | 1 |
| live, then Opus 5.6 with the whole page agrees | 32 | 0 |

That was found by looking, on answers used before, so it is a lead and not a result.

## Change
Nothing in the app yet. The test compares, on the same answers:
- `live`: the marker the app has, Sonnet 5.5 with one line of the page.
- `opus`: the same prompt on Opus 5.6 at low, with the whole document in front, in the live marker's place.
- `live+opus`: `live`, and when it says right, `opus` too. When they differ, the second mark counts, so the answer is half right or wrong.
- `live+jev`: the same with jev-1.16.0, one question ("is it all there?"), cut 0.42 as set in run 52778226634. When Jev says no, the answer is half right.

A second marker that gives no mark leaves the answer without one, and the learner sends it again. Both marks together must fit in the app's 15 seconds.

A right mark that should not be one: the goal asks which way water moves, the answer says toward the fresher side in the page's own words, and it is marked right.

## Material
Code: `evals/tutor/second-check.ts`, answers: `second-check.json`.
- 30 new goals, three from each of the ten documents, none of them used before, each with one line of its document. Six answers a goal: two right ones by different routes (one holds a small mistake about something the goal does not ask), two half right ones, one that reverses the main idea while sounding sure, and one that says true things that do not answer the goal. gpt-6.2-sol wrote them, which marks nothing here.
- And the case the earlier work began with.
- True marks: two fresh blind readers, neither of them Claude, on a mixed sheet that does not show the kinds. They read before the paid run. Where they differ, the kind the writer meant counts if one of them said it. Otherwise the answer is unclear and decides nothing. An answer both readers call something else than the writer meant counts as the readers say.
- Two runs. The first counts, as in the app, and the second shows whether it holds.

## Decision rule
In code: `decide`. A second look can never pass more than `live` does, so the questions are how much it removes and what that costs. A contender is kept if:
- it passes at least 3 fewer answers that are not right than `live`, and at most half as many, in the first run and over both;
- it marks down at most 1 in 10 more of the right answers;
- it leaves at most 2 more answers without a mark;
- a right answer takes at most 3 seconds more at the median;
- the case this began with is right in both runs.

Of those kept, the one that passes fewest wins. One apart is a tie, then the one that marks down fewest right answers wins, and two apart is a tie. Then the simplest: `opus`, `live+opus`, `live+jev` (a new provider would see learners' words, which Jon has not agreed to).

If `live` passes fewer than 3 in the first run, no contender can be kept. That says the live marker is strict enough on these answers, not that a second look is useless.

Nothing goes live from this run. A winner is built next, read, and put to Jon.

## Limits
AIs wrote the answers and set the marks. About 120 answers are not right, so a marker that passes none could still pass up to about 1 in 40 (the usual 3 in n). The documents were used before, the goals were not. In a visit from Home the page is not at hand today, so a marker that needs it must be given it.

## Spend cap
About 180 answers x 2 runs. Sonnet 5.5 about 0.3 cents a mark and Opus 5.6 about 1.1 cents, from the last run. Expected $5 to $6. Hard stop at $8. Through `pnpm eval:tutor:ci`, after Jon approves it on GitHub.

## Result
Fill after the run.
