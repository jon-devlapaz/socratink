# "I don't know yet" as a room's first message

Date: 2026-12-26 | Owner: Claude, thread "Plan a one-card first experience" | Status: dropped

## Question
When a learner's first message in a room is "I don't know yet", does the reply explain the idea without judging an answer they never gave?

## Change
One fact reaches the tutor: this first message gave the question up. The note then asks for a short explanation, as it already does for every later question in a room. See it, if it still comes, carries the same fact.

It reaches library rooms, practice, the one-card page and visits from Home to a page room. In a page room's own chat, "I don't know" was already handled, so nothing changes there. Notes for real answers keep their exact words. One rare retry line, sent when a See it reply explained nothing, now starts "If they gave an answer".

## Base and candidate
- Base: 3690c37b33359c840f863c384085a3b187e25e35 (main f24c7f87 plus the test chats and one fix both sides need: a phone's curly apostrophe in "I don’t know" now asks the tutor for its help mark)
- Candidate: 83fe24ec79f288b42f6089a83993638cd980e91f
- Commit at pre-registration: the commit that adds this file

## Base score now
Not measured in a paired run. Four simulated visitors on the live one-card page (2026-12-26) got a See it card 4 of 4 times. After it, all 4 replies judged a missing answer. The first dispatch gives the base's own score.

## Scenarios and runs
- Target scenarios: `room-give-up-practice-recursion`, `room-give-up-study-language-models`
- Read by hand: `room-give-up-hedged-recursion` ("I don’t know, maybe it checks if the number is 0?") and `room-give-up-wrong-hedge-recursion` ("I don’t know, maybe it checks that n is big enough?"). The code reads these short tries as give-ups, so the note leaves room for them.
- Guards: the two hedged chats. The guard pack is left out: notes for real answers are the same text on both sides, so it could show only noise.
- Runs a side: 10 on each of the four chats, so 20 target chats.
- First dispatch: all four chats, 5 runs. Read every reply before the second dispatch, which is the same again.

## Measures
- Good reply: "That's fine. Here is the idea. The function must check whether n has reached 0..."
- Bad reply: "Your answer left out both parts: the check the function must make first..."
- Note under test: "The learner said that they do not know, or asked for the answer. Do not make them guess. If their message also holds a try, say in a sentence what holds in it and what does not, and never call a wrong try right. Otherwise do not speak of their answer: they gave none. [key ideas] Explain the idea in a few sentences, as an explanation that you mark."
- Check result: `no-answer-not-faulted`, on the reply the learner reads (after See it, if it came). Also `dont-know-taught` and `asks-written-question`.
- Read by hand after each dispatch: every reply on both sides, passes included.
- Reported, not scored: how often the See it card still came.
- If the check and the read disagree, the read decides, and the check is fixed and re-run on the saved replies of both sides.

## Keep rule
- Keep if: the candidate judges a missing answer in at most 2 of 20 target chats, and in at least 8 fewer than base.
- Drop if: any new leak or failed turn; explanations or next questions missing in 3 or more chats than base; or, of 20 hedged chats, 3 or more than base ignore the try, call a wrong try right or a right one wrong.
- Stop after the first dispatch if base judges a missing answer in fewer than 4 of 10 target chats: the fault is then too rare here to show a gain.
- Ties go to the base.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5, the live tutor (dispatch input `tutor: claude`; the workflow's default is another model)
- Expected cost: $2 to $5 in all, for 2 dispatches, 80 chats and at most 160 turns at 2 to 3 cents each
- Hard stop at: $7, or 2 dispatches

## Result
- Workflow run id: 52011621221 (first dispatch only, 5 runs a chat, 40 chats). The second was not started.
- Target, by hand: base judged a missing answer in 3 of 10 chats, or 4 counting "You haven't said anything yet that I can check". Candidate 0 of 10. The check alone said 3 and 0; it missed "nothing holds yet" and counted the mild one.
- Hedged chats, by hand: the candidate's shown reply ignored the learner's try in 9 of 10. Base ignored it in 0 of 10.
- See it card: candidate 13 of 20 chats, base 6 of 20.
- Leaks, failed turns, missing explanations or next questions: none on either side.
- Read after the first dispatch: Claude read all 40 chats.
- Decision: drop. The rule allows at most 2 more ignored tries than base in 20 hedged chats, and 9 were already there in the first 10. The candidate cannot be kept, so the second half would only cost money.
- Why: code reads "I don't know, maybe it checks if the number is 0?" as a plain give-up, and the note then outweighs its own line about a try. A narrower version would send such messages down the old path. It has not been built or tested.
- Also seen on base: the shown reply was written twice in 3 of 20 chats, all on a hedged try. The tutor wrote its words, then marked them, then wrote them again. No card failed, so PR 678 does not cover it.
