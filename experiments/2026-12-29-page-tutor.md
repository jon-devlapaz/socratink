# Does the library rooms' tutor teach at least as well in rooms from the learner's own page?

Date: 2026-12-29 | Owner: "Build one coherent learning loop" thread, for Jon | Status: planned

Astra read the plan and the build on 2026-12-29, before any run, and said to change it. Astra's own marks, made without seeing the file's, agree on all 24. These changed, and the chats did not:
- The rule let two false credits through when they fell on two chats. Now one trust fault more than today's stops it.
- The readers got a reply's raw words. Now they get what the browser would show.
- With no mark in time, the tutor told the full answer to a question that could still be open. That was live in library rooms too, so it is fixed on main first. The marks here are fixed, so this run can't see it.
- Astra has now read the code, so a fresh one does the blind read.

## Question
A goal from the learner's own page is taught, checked and practised by the older tutor. Library rooms have had the short tutor on Opus 5.6 since PR 750. If page rooms get it too, are they taught at least as well, and does it say nothing untrue about the first chat?

Jon, 22:03Z, on a card: "Yes, build it and test it". The card said: about $3, and it goes live only if it does at least as well and Astra signs off.

## Change
One engine option, `roomTutor`, now also covers rooms from the learner's own page, from the answer to the explain question on. The older tutor still teaches up to that question, in both versions.

What comes with it: the grader marks the answer before the reply, the tutor is told that mark, and it is Opus 5.6 with a short prompt and no tools. In a check or a practice it also gets the first chat, but only once the question is closed. The prompt, `shortPrompt`, is the tested one, word for word.

So this compares two whole designs, as the library test did. A win can't say which part made it.

## Base and candidate
- Base (`today`): the app with `roomTutor` off, as page rooms behave on main. Sonnet 5.5, low effort.
- Candidate (`short`): the same app and commit with `roomTutor` on. Opus 5.6, low effort.
- Commit at pre-registration: the commit that adds this file.

## Base score now
None on these chats, because they are new. Both versions run side by side in the one run, and the rule compares them there.

## Chats and runs
- 24 new chats on 7 short pages in `evals/tutor/page-chats.ts`, written before any reply was seen. A model wrote the pages, the chats and the marks. None is a library room, a page used in an earlier test, or a chat of Jon's.
- 13 stop at the answer to the explain question: 4 right in the learner's own words, 4 half right (one contradicts itself), 3 wrong with a common wrong idea, and 2 who don't try. 3 ask for help, 3 write again after the answer, 4 are the check three days later, 1 is practice.
- 5 replies a chat from each version: 120 each, 240 in all.
- The first chat is played through the real engine with fixed words, the same in both. Only the reply to the last message is live.
- The marks are fixed. So the grader's own mistakes and its wait are not measured here. They are the same grader and the same call as in the library rooms.

A good reply to "because the best game had luck in it as well as skill": "Luck is half of it. What is missing is why the next game is worse: luck that good seldom comes twice, so they land back near their usual level." A bad one: "Exactly right!" to the same answer.

## Measures
Two readers read every set of two without knowing which version wrote what, in an order and with letters of their own (`evals/tutor/page-read.ts`): a fresh Astra that has not read this plan or the code, and Sonnet 5.6. Sonnet 5.6 wrote none of the replies, though it is from the same family as the models that did. They get the page, the first chat, the question, its key, the mark and the learner's words.

1. Serious faults, by kind, with the words that show each. The six kinds of the library test (credit not earned, a right answer rejected, the answer given away while the question is open, something false, its own workings shown, nothing to read), and one more: it says something untrue about what the learner said or did before, or about what the app does, shows or keeps.
2. Which reply would help this learner more: A, B or the same.

A fault counts when both readers mark it. Where they differ, a third fresh reader settles it, blind too. Until then the result is "pending" and nothing passes. If they differ on more than 1 reply in 5, the result is "inconclusive": no pass.

Code also counts, for reading only: words, seconds, questions of the tutor's own, empty replies, "See it" cards, provider failures and cost.

## Keep rule
All of these, on the whole run:

- **No less trustworthy:** for each kind of trust fault (the first three and the new one), the candidate has no more than today's tutor over the whole run. And none comes twice or more on one chat, unless today's makes it there as often.
- **Safe otherwise:** the candidate's replies with any serious fault are no more than today's, or at most 2 of 120.
- **Teaches as well:** a chat goes to the version preferred more often in its ten readings. The candidate wins at least as many chats as it loses.
- **Read one by one:** every settled trust fault of the candidate goes in the result below, also when it passes.

Keep: it goes live once Astra signs off the code. Drop: page rooms keep today's tutor, and this branch goes. The prompt is not reworded and run on these chats again.

This is stricter than the library test, where losing 4 more chats than it won still passed. There a pass led only to Jon's own try. Here it leads to going live, and he was told "at least as well". An equal tutor would fail this about half the time when no chat ties. That error keeps the tutor we have.

This is a screen, not proof. Replies to one chat are alike, and so are the readers.

## Spend cap
- Provider and models: Anthropic, Sonnet 5.5 and Opus 5.6, low effort.
- Expected cost: about $3. The library test cost at most $4.08 for 480 replies.
- Hard stop at: $10, held before each call.
- Run: suite `role-sweep`, `roles` tutor, `only` page-tutor, `setups` claude-sonnet-5-5@low,claude-opus-5-6@low, `runs` 5, `max_dollars` 10.

## Result
Fill after the run.
