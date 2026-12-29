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

NOT SHOWN. The second draft had learned the open decisions, not Jon. The skills helped on 4 hidden decisions and hurt on 5. They hurt most by asking for more research when he was ready to build.

## What went wrong on the way
- A first version listed the options. An agent told to go by wording alone scored 20 of 22, so that version measured nothing.
- The rules given to both sides left out one line, that every PR waits for Astra's audit. At least two hidden decisions turned on it, so both sides score a little low. The comparison is unaffected.

## Limits
- Decisions where Jon overruled an agent were gathered on purpose: 19 of the 32. These are not everyday rates.
- The situations are an agent's summaries, thinner than what a working agent knows.
- The ten principles tested here were then cut to seven, with new rules for lines 1 and 5, and Jon agreed. That version is untested, and the hidden set is now used up.

## Next test
Before each real question to Jon, an agent writes down its guess and its recommendation, as the `design-principles` skill says. New decisions are the only unseen ones left. After 30 answered rows, compare how often the guess was right with how often the recommendation was. No extra autonomy before then, and only with Jon's yes.
