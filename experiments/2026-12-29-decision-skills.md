# Do three decision skills help an agent predict Jon?

Date: 2026-12-29 | Owner: Claude | Status: not shown

## Question
Given a past decision, does an agent with the `design-principles`, `project-goals` and `empirical-research` skills say what Jon said more often than one with only `AGENTS.md` and the project instructions?

## Method
- 54 real decisions, 1 to 28 December, gathered by two agents. 22 were open for drafting. 32 stayed hidden until the text was frozen.
- The agent sees the situation and the question, never the options, and writes what Jon decided. Two readers who don't know the side match that to an option. A hit needs both to agree on Jon's option.
- Three runs a side. Rule, written before the hidden run: keep if the skills average at least 3 more hits of 32, and calls marked "decide alone" are right at least as often.

## Result
| | Today's rules | With the skills |
|---|---|---|
| 22 open decisions, first draft (2 runs) | 10, 11 | 12, 11 |
| 22 open decisions, second draft (2 runs) | not rerun | 21, 19 |
| **32 hidden decisions (3 runs)** | **10, 9, 8** | **8, 10, 8** |
| Hidden calls marked "decide alone", right | 11 of 28 | 10 of 27 |

NOT SHOWN. The skills averaged 8.67 hits and today's rules 9. The rule needed 3 more. The jump on the open decisions with no gain on the hidden ones fits overfitting to the open set.

Hits out of 3 runs, on the hidden decisions where the two sides differ:

| Decision | 1 | 3 | 4 | 6 | 8 | 10 | 20 | 29 | 30 |
|---|---|---|---|---|---|---|---|---|---|
| Today's rules | 0 | 2 | 3 | 3 | 1 | 1 | 2 | 3 | 0 |
| With the skills | 2 | 1 | 0 | 2 | 2 | 2 | 1 | 2 | 2 |

The skills did better on 4 and worse on 5, mostly by one run, which is within luck. The largest drop is decision 4: Jon said build, and all three replies with the skills wanted research and a second opinion first. One of three did the same on decision 29. This is the author's reading of those replies, not a measured cause.

## What went wrong on the way
- A first version listed the options. An agent told to go by wording alone scored 20 of 22, so that version measured nothing.
- The rules given to both sides left out one line, that every PR waits for Astra's audit. At least two hidden decisions concern that audit. The effect on either score, and on the comparison, is unknown.

## Limits
- Decisions where Jon overruled an agent were gathered on purpose: 19 of the 32. These are not everyday rates.
- The situations are an agent's summaries, thinner than what a working agent knows.
- The ten principles tested here were then cut to seven, with new rules for lines 1 and 5, and Jon agreed. The rest of the text changed after a review by Astra. That version is untested, and the hidden set is now used up.

## Next: a calibration check
Before each real question to Jon, an agent writes down its guess and its recommendation, as the `design-principles` skill says. After 30 answered rows, read how often each was right. This shows how well agents anticipate Jon. It can't show that the skills beat today's rules, because both come from the same agent and Jon sees the recommendation. It grants no autonomy: that needs its own test and Jon's yes.
