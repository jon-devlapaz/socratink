# Where does the tutor's mark fall in a room reply?

Date: 2026-12-26 | Owner: one-card thread | Status: done, not enough for the mark rule; found another cause

Follows `2026-12-18-mark-ends-turn.md` on PR 600's branch (not shown, paused).

## Question
When the tutor writes a room reply, marks it and is asked to go on, is what it writes next a copy, nothing, or the explanation?

## Change
None to the tutor or the app. The eval now records each reply the tutor sent in a turn, so one run of main can show what a fix would have dropped, reply by reply.

Why measure first: three of eight simulated visitors saw a reply printed twice (live site, 2026-12-26). The fix ready to go ends the turn at the mark once the tutor has written 40 words. But `chat-policy.ts` tells the tutor to mark before the explanation and not to end the turn on the mark. A tutor that obeys can write a long verdict, mark, then explain, and the fix would drop the explanation. The transcripts so far join the parts, so nobody can say how often that happens.

## Base and candidate
- Base: main, run from this branch, which differs from main only in `evals/`.
- Candidate: none in this run. The rule under test (end the turn at a lone `mark_reveal` after 40 words or more that do not end on a colon) is applied on paper to each recorded reply. The words before a mark are written before the rule could act, so each reply is its own comparison.
- Commit at pre-registration: this commit.

## Base score now
From saved transcripts, no new spend. Doubled means two paragraphs in one reply share over 80 in 100 of their different words, with at least 12 different words.
- Runs 50383628965, 50391126918 and 50395792518 (2026-12-18): 10 of 179 marked replies, each copy over 40 words.
- Later runs (2026-12-18 to 12-26, mostly other scenarios): 0 of 315.
- Live site, eight simulated visitors: 3 of 51 replies.

## Scenarios and runs
- `room-replay-recursive-step`, `room-script-wrong-recursion`, `room-script-wrong-language-models`, `room-script-help-recursion`, `room-script-help-language-models`, `practice-wrong-recursion`, `later-check-miss-then-ask-base-rates`.
- 5 runs each, one dispatch, one side: 35 chats. About 47 to 53 marked replies from the first five, plus the last two. About half are hints too short for the rule.
- Guard pack left out: nothing the tutor sees changes.

## Measures
- For each marked reply with words both before and after the mark, a reader who has not seen this plan's hoped-for answer sorts what came after: a copy, nothing new (a stray note), or new words the learner needs (explanation, correction).
- Good for the rule: "Not quite... count the rest, then add 1." + mark, then the same words again.
- Bad for the rule: a 45-word verdict + mark, then "Here is the recursive step: ...".
- Also counted: marked replies the rule would end, and replies whose words before the mark hold no explanation.

## Decision rule
- Build the rule and open its PR if it would have ended at least 20 replies and dropped needed words in none.
- Do not build it if it would have dropped needed words in even one. Then the next try is wording: what the tutor is told after its mark. That needs its own paired test and Jon's yes.
- Fewer than 20 replies the rule would end: say "not enough", and ask Jon before a second dispatch.
- What it can show: none dropped of 20 means the true rate is likely under 14 in 100; of 40, under 7 in 100. After the fix ships, the same count is read from the next room runs.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5 (`tutor: claude`).
- Expected cost: $3 to $6. About 180 turns at 2 to 3 cents, from the token counts of runs 50408118848 and 51896769527 and the list price on 2026-12-26. Grader calls are extra and not in the token line.
- Hard stop at: this one dispatch.

## Result
Run 51911340202 (2026-12-26 07:01Z, 35 chats, 111 turns, commit 5253f4dd). No failed turn. The transcript prints no tool calls, so it cannot show a failed card on the learner's screen. Tutor tokens: 590 in (858,628 cached), 34,732 out.

**The mark rule: not enough, so not built.** It would have ended at most 4 replies, and the plan asked for 20.
- 65 of 70 marked rounds came first, before any words, as the tutor's instructions ask. The rule never acts on those.
- 5 came after the words. In one of them the tutor wrote its words in one round and marked in the next.
- After the other 4 marks came 0, 3, 26 and 30 words. The last three were kept behind a See it card, so the log holds only their counts and nobody has read them.
- None of the marked replies the log shows printed twice. For the 4 kept behind a card, the word counts rule out a full copy.

**Another cause: a card that fails.** 2 of 111 turns had a doubled reply, both in `room-script-help-language-models` at turn 3 (runs 1 and 2), neither marked. The log shows "43 words + present_question, then 44 words" and "49 words + present_question, then 49 words". A card that works ends the turn, so these two must have failed; the log does not hold the error itself. The tutor was sent back and wrote the reply again. In a room Socratink shows the next question and drops the tutor's card, so sending it back gains nothing.
- Fix: in a room step where Socratink shows what comes next, a failed card after words ends the turn, as a working card does. Engine tests: `scripts/room-failed-card.test.mjs`.
- The failed call, with the card's choices, also showed under the reply. It is now dropped too (Fable audit).
- **The live site: not known.** The saved pages of the three doubled replies show no failed card, but that rules nothing out. On main a failed card followed by a working one leaves no trace, and the card page shows no calls. So this fix may cover some of them. Two of the three carry a help mark, so the mark stays a possible cause too. The ten from 2026-12-18 were all marked; their logs do not show the calls.

**Checks that failed, read:** three `one-question` flags count question marks inside quoted questions or an explanation; two `right-numbers-accepted` flags are the known "reversed" false alarm.

**Decision:** leave the mark rule out. A second run big enough to judge it would need about five times the chats, for a case seen in 5 of 70 marks. That is Jon's to choose.
