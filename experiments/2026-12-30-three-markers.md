# Three markers for answers to a goal from the learner's own page

Date: 2026-12-30 | Owner: Jon | Status: run, `rule` wins

## Question
Which marker should mark these answers in the app: today's with the written rule and a forced reply shape, Opus 5.6 with the rule and the whole page, or Jev in the marker's place? Jon chose to test all three on the same messy answers (12-30, "Yes, test all three").

## Why
On 99 clean answers the written rule and Jev were level (`2026-12-30-marker-rule.md`). Those answers were written by Claude, the rule lost marks to broken replies, and neither was tried on messages that are no answer. A stronger model with the whole page shows whether a better model makes this fairer by itself.

## Markers
Code: `three-markers.ts`. All get the same question and message.
- `today`: `gradeAnswer` as it is, Sonnet 5.5 at low, one quote from the page.
- `rule`: the same, with the rule of the last test, and a reply shape the API enforces (`replyShape`). A right mark has a place for a slip and none for a wrong idea. The slip is taken out before the app's own check, so the map never sees it.
- `page`: `rule` on Opus 5.6 at low, with the whole document in front.
- `jev`: jev-1.16.0, one quote. The two questions and cuts of the last test, unchanged (0.42 and 0.82), and a third question, whether the message tries to answer (cut 0.5, not set on anything).

## Material
31 goals from ten documents, all used before, with new messages: a right, a half-right and a wrong one for each, and one message a document that is no try. gpt-6.3-astra wrote them as adults typing from memory: typos, hedges, corrections, guesses put as questions. The writer is neither Claude nor Jev. Its first draft gave the kinds away: 8 of 31 half-right answers admitted a gap and no other answer did, and many right ones read like notes. The same writer evened that out before anyone marked them. Eight right answers have a slip meant not to affect them (g2, g9, g13, g16, g20, h1, h4, h9).

True marks come from two blind readers, a fresh gpt-6.3-astra and a fresh gpt-6.2-sol. Where they differ, the one the writer meant counts; when neither is, the message is unclear and decides nothing. Before the run they agreed on 97 of 103. True marks: 38 right, 28 half right, 26 wrong, 10 no try, 1 unclear. On 11 messages both readers agreed against the writer, and the readers count.

A message the app itself takes as no answer (`held`) reaches no marker, here as in the app, so it decides nothing. Two are held back: a right answer (g1) and a wrong one (g7), both partly put as a question. That is a fault of the app, whichever marker wins.

## Decision rule
In code: `decide`. The first run counts, as in the app. A contender must, against `today`:
- fix at least 5 more unfair marks than it adds, also counting only messages both marked, so that no mark is no fix;
- pass no more answers that are not right, in the first run and in any run (a message counts once, if any run passed it), also counting only messages both marked;
- leave at most 1 try without a mark in any run;
- mark at most 1 more message that is no try;
- mark the case this began with right in all 3 runs.

Of those that do, the lowest cost wins. Costs: a right answer marked down 1, one that is not right passed 2 (a learner does not notice it), a half-right one called wrong 1, a wrong one called half right 0.5, a try with no mark 1, a mark on no try 1. Every contender within 3 of the lowest cost is tied with it, and the simplest of those wins: `rule` (same model and provider), then `page` (same provider, more cost), then `jev` (a new provider sees learners' words, and something else must write the note).

If a contender fails only on tries without a mark, and those notes show 429, 529 or a timeout, the run decides nothing about that contender: the provider was busy.

If none pass, nothing changes in the app and the marks are read by hand.

## Limits
About 31 messages of each kind, so only a clear difference shows. An AI wrote the messages and AIs set the true marks. The writer and both readers share a maker, and the first reader is the writer's own model, so they may share blind spots. The goals were used before, and Jev's cuts were set on other answers to 20 of them. The rule and the readers' sheet share one standard. No message says "I can't remember", which real learners do. In 5 of the 8 slips the learner sounds unsure of the slip, which may make them easier to forgive. Help given before the answer is not tried here: every message follows a bare question, so `aided` and `unprompted` are only recorded. Nothing here is about learning. Whether the tutor names the slip is a later test.

## Spend cap
1,224 marks through `pnpm eval:tutor:ci`: about 920 calls to Claude and 920 to Jev, before retries. Expected $5 to $7. Hard stop at $15, and the runner takes no other number of runs and no higher limit. A call the provider refuses costs nothing. If it will not take the forced reply shape, the run starts no new marks and decides nothing.

## Result
Run 52812543286 at b5a41c73e, 12-30, at most $4.93. All 1,224 marks came back and no call was refused. `decide` picks `rule`, also if the one unclear message goes against it.

| First run, 100 messages | today | rule | page | jev |
|---|---|---|---|---|
| Right answers marked right (of 37) | 19 | 32 | 34 | 32 |
| Not right, but passed (of 53) | 3 | 3 | 4 | 6 |
| Half right called wrong (of 28) | 8 | 4 | 3 | 8 |
| Wrong called half right (of 25) | 7 | 4 | 2 | 5 |
| Tries with no mark | 0 | 0 | 0 | 1 |
| No tries marked (of 10) | 0 | 0 | 0 | 0 |
| Cost | 35.5 | 17 | 15 | 27.5 |
| Gates failed | | none | both on passing | both on passing |
| The case this began with | partial x3 | correct x3 | correct x3 | correct x3 |
| Median time | 1.13 s | 0.86 s | 1.46 s | 0.07 s |
| Replies sent back (of 306) | 18 | 0 | 0 | |
| Claude cost a mark, cents | 0.20 | 0.27 | 1.13 | |

What it does and does not show:
- `page` is not shown to be worse than `rule`. It fails by one message, and one of its four passes changed in a repeat. With that gate passed, the tie would still go to `rule`.
- The API takes the forced shape on both models, and it ended the replies that broke.
- All 5 right answers `rule` marks down (g1 half, h2 half, h7 half, g15 half, g19 wrong) were written as half right or wrong, and both readers called them right. Every answer that was written as right and read as right got its mark.
- `rule` passed h1 wrong in all three runs: it reverses the idea, and the other three markers caught it. It also passed g8 half and g14 half. It fixed two that today's marker passes (g4 half, g11 half).
- `rule` marked all 8 right answers with a slip as right but named the slip in 3; `page` named all 8. The slips are about the page, and `rule` sees one line of it. The tutor sees the page, so naming the slip is a job for the tutor, tested next.
- Jev's third question skipped every message that was no try, and also one real try (h2 right) in two of three runs.
- Every marker said `aided` false on every mark, as it should with no help given.

The runner and its messages are in git at b5a41c73e. `evals/tutor/page-marker.ts` keeps the messages of the last test with their true marks, and runs them on the marker the app has.
