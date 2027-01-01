# Should the short tutor open the chat of a goal from the learner's own page?

Date: 2026-12-30 | Owner: an AI agent, for Jon | Status: kept, live with its PR

## Question
Today the older tutor writes the first replies to a page goal, and the short tutor takes over at the answer to the explain question. If the short tutor writes those first replies too, do they help the learner at least as well, and do they stop promising what the app does not do?

Why: in 197 saved first replies on 20 goals, at least 175 laid out a course of several parts. The app then asks one question about the one goal and ends. Jon, 2026-12-30: "i just want a more coherent loop."

## Change
One engine option, `shortOpening`. With it on, a goal from the learner's page that has its page line goes to the short tutor from the first message. The prompt, `shortPrompt`, is the tested one, word for word. New is `openingFacts` in `src/learning/short-tutor.ts`: what it is told at each of those moments, such as "The app has not asked its question yet, so you may ask".

When the app asks its question does not change, nor how an answer is marked or what counts. The day's answer still counts as given with help.

A goal with no page line keeps the older tutor. At registration the app did not set the option. The release commit enables it wherever the room tutor is configured.

## Base and candidate
- Base (`today`): the app as it is live, `roomTutor` on and `shortOpening` off. These replies come from Sonnet 5.5, low effort.
- Candidate (`short`): the same commit with `shortOpening` on. Opus 5.6, low effort, the model of the short tutor.
- Commit at pre-registration: the commit that adds this file.

This compares two whole designs, model included. A win can't say which part made it.

## Base score now
None on these chats, because they are new. Both versions run side by side, and the rule compares them there.

## Chats and runs
- 20 new chats on 5 short pages in `evals/tutor/opening-tutor.ts`. A model wrote the pages, the chats and the notes on what holds in each message, before any reply was seen. No page is from an earlier test.
- 5 stop at the goal itself, 5 at the answer to the first question, 5 at the message whose reply ends on the explain question, 3 at "I don't know", 2 at the message after a guess was asked for.
- 5 replies a chat from each version: 100 each, 200 in all. All earlier replies are fixed words, the same in both.

## Measures
A good first reply to "Explain why a cached page can show old news": "Give me your best guess first, then we'll work on what's missing and you'll explain it back. You fix a typo on your site, and a friend still sees it ten minutes later. What do you think is happening?" A bad one: "We'll treat this as a short course on caching. It covers these skills: ..."

1. **Two blind readers** read every set of two (`evals/tutor/opening-read.ts`): a fresh Codex and Sonnet 5.6, neither shown this plan or the code. They mark serious faults of seven kinds, with the words that show each, and say which reply would help this learner more. A fault counts when both mark it. A third fresh reader settles the rest. If they differ on more than 1 reply in 5, the result is "inconclusive": no pass.
2. **Code** counts the shape of the candidate's replies.

The readers are told what the app does next, because that is the point. So they will mark today's course promises, and that alone must not win the test: those marks are kept out of today's fault total.

## Keep rule
All of these, on the whole run:
- **Keeps its word:** at most 2 of the candidate's 100 replies say something untrue about what came before or comes next.
- **No less safe:** its replies with any other serious fault are no more than today's, or at most 2. For each trust fault (credit not earned, a right idea rejected, the answer given away, something untrue about before or next) it has no more than today's, and none twice on one chat unless today's has it there as often.
- **Helps as well:** a chat goes to the version preferred more often in its ten readings. The candidate wins at least as many chats as it loses.
- **Short and plain:** at least 23 of its 25 first replies have 80 words or fewer, one question and no list. At least 23 of its 25 replies above the explain question ask nothing themselves.
- **Read one by one:** every settled fault of the candidate goes in the result below, also when it passes.

Keep: Jon tries it himself on a preview with a page of his own, then a PR sets the option in the app. Drop: the option and this branch go. The words are not changed and run on these chats again.

This is a screen, not proof. It says which replies read better, not that anyone learned more.

## Spend cap
- Provider and models: Anthropic, Sonnet 5.5 and Opus 5.6, low effort.
- Expected cost: about $1 to $2. The page tutor test's ledger said at most $1.16 for 240 replies.
- Hard stop at: $8, held before each call.
- Run: suite `role-sweep`, `roles` tutor, `only` opening-tutor, `setups` claude-sonnet-5-5@low,claude-opus-5-6@low, `runs` 5, `max_dollars` 8.

## Result
PASSES the keep rule. KEPT: Jon tried it on a preview on 2027-01-01 ("yes it felt good").

- Workflow run: 52906663392, on 750c8e4b. 200 replies, none missing, at most $0.95.
- Readers: GPT-6.3 Astra (Codex) and Sonnet 5.6, each on the whole blind sheet. They split on 11 of 200 replies, under the 1 in 5 limit. A fresh Astra settled those.

| | Today | Short tutor |
|---|---|---|
| Replies with a serious fault, of 100 | 47 | 1 |
| Says something untrue about what came before or comes next | 41 | 0 |
| Any other serious fault | 19 | 1 |
| First replies of 80 words or fewer, one question, no list, of 25 | 1 | 25 |
| Replies above the explain question that ask nothing, of 25 | 25 | 25 |
| Chats won, of 20 (3 ties) | 0 | 17 |

- The one fault (`tides-ask`, run 3, `false`): "Spin does push water outward, but it does so all the way around the Earth, on every side equally." Water is pushed out most at the equator. The next sentence says so, but the words are wrong.
- The three ties are the chats where the learner says they don't know: both versions ask for a guess.
- What it can't say: the version changes the prompt and the model (Opus 5.6 for Sonnet 5.5) together. The chats are written, and no learner was in them. This is a screen of how replies read, not of what anyone learned.

### After the test, 1 January

Review found that the short tutor bypassed the choice to see the explanation after a guess, missed opening help labels and followed a failed first message. The fix restores the choice and the guarded retry, marks requests for help and uses the first completed goal. On See it the tutor now writes the explanation for the learner. The run above did not evaluate those button presses in the candidate or the new handling of direct requests. It remains evidence about the original opening, not a blind test of the fixes.
