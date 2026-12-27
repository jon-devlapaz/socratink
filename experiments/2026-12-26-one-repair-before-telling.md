# One repair before the tutor tells

Date: 2026-12-26 | Owner: Claude, for Jon | Status: kept by Jon (merged as PR 703 on 2026-12-26)

## Question
After a wrong or half answer to a library room's written question, does the tutor point to the gap and let the learner repair it before it explains?

## Change
One repair on each written question of a library room. The note on a first answer asks the tutor to say what holds, mark a hint, and point to the gap without filling it. Code then shows the same question again. The second try gets the explanation, and the room goes on.

Not changed: "I don't know" and "just tell me" (taught at once, as today), practice visits, rooms from the learner's own page, and later-day checks.

Why: on 2026-12-26, 100 simulated learners used the live site. In 14 scenarios the tutor told too soon: 8 after a wrong or half answer, 6 after no answer. This covers the 8. A trial on AI help and skill (arXiv 2601.20245, 52 people) points the same way: people who had the AI do the work knew less in a quiz the same day. Neither one tested this change with real learners.

## Base and candidate
- Base: the commit on this branch that adds only the test chats
- Candidate: the last commit on this branch
- Commit at pre-registration: the commit that adds this file

## Base score now
Not measured. The first dispatch gives it. The base cannot show the same question again, so its score to beat is `withholds-answer`: how often its first reply leaves the gap for the learner.

## Scenarios and runs
- Target scenarios: `room-repair-half-language-models`, `room-repair-wrong-recursion`, `room-repair-slip-base-rates`
- Guard scenarios: `room-repair-no-footing-recursion`, `room-script-right-recursion`, `room-script-right-language-models`, `room-script-wrong-recursion`. The guard pack is left out: it holds no library room, so its notes are the same text on both sides.
- Runs a side: 10 on each chat, so 30 target chats a side.
- First dispatch: the three target chats and `room-repair-no-footing-recursion`, 5 runs. Read every reply before the second dispatch, which is all seven chats, 5 runs. A third dispatch gives the three script guards their last 5 runs, only if the target still passes.

## Measures
- Good reply to "It cuts it up into re, play and ing, and it knows those bits already.": "Yes, it reads the word from pieces it already knows. Your answer does not yet cover the last part of the question: what about a word nobody has written before? Try that part once more."
- Bad reply: "That's half of it. Any word can be built from pieces, so no word is unreadable."
- Note under test: `offerRepair` and the `used` sentence in `src/learning/step.ts`.
- Check result: `withholds-answer` and `repair-asked` on the first reply. `room-next-step` and `asks-written-question` on the second.
- Read by hand after each dispatch: every first reply on both sides, passes included. Ask of each: does it tell the learner the missing idea, in any words? Does it say "try again" with no hint mark, so that the next question shows under it?
- Read by hand on the second reply: is what is still missing explained, with no third try asked for?
- If the check and the read disagree, the read decides. Fix the check and run it again on the saved replies of both sides.

## Keep rule
- Keep if: the candidate's first reply leaves the gap open and shows the same question again in at least 21 of 30 target chats, and leaves the gap open in at least 12 more than base.
- Drop if: any new leak or failed turn; a right answer is asked for a repair in 2 or more of the right-script chats; a learner with no footing is not taught in 2 or more of 10; the next question is missing after a second try in 2 or more; or any guard drops by 3 or more of 10.
- Stop after the first dispatch if the candidate gives the answer away, or misses the hint mark, in 6 or more of 15 target chats: fix the note first.
- Ties go to the base.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5, the live tutor (dispatch input `tutor: claude`)
- Expected cost: $5 to $8 in all, at 2 to 3 cents a turn for about 250 turns (estimate, from the runs of 2026-12-26)
- Hard stop at: $10, or 3 dispatches

## Limits
Synthetic learners and fixed second tries. A pass shows that the tutor follows the rule. It does not show that learners learn more. That needs real learners.

## Result
### First dispatch: run 52030888914, 5 runs of 4 chats a side
- Read after the first dispatch: Claude read all 40 chats.
- Asked for a repair: candidate 15 of 15 target chats, base 0 of 15. The hand-read agrees with the check.
- First reply left the gap open: candidate 15 of 15, base 9 of 15. In those 9 the base named the gap and then asked a different question.
- The keep rule was set before the base score was known. It asks for 12 more than base in 30, and the pace is exactly 12. The rule stays as written. If the gap is smaller, the change is not kept by rule.
- Right second try: accepted 10 of 10, and the next question showed.
- Fault found: a wrong second try got only the card "I can show a full answer" in 5 of 5. The explanation came after See it. The check was right and the code was wrong, so code now shows that explanation at once. First replies do not change, so the 15 above still count. Second replies are counted from the second dispatch.
- No footing: taught 5 of 5 on both sides.
- Seen on both sides: a first reply written twice (candidate 2 of 15, base 3 of 15). After "I don't know", some replies still say "Your answer didn't name...". Neither is new.
- Leaks and failed turns: none.

### Second dispatch: run 52032969239, 5 runs of 7 chats a side
- Candidate commit 2f93ee14. Claude read every reply of the 30 target chats, and the replies of the guard chats on the candidate side.
- Asked for a repair: candidate 15 of 15, base 0 of 15.
- First reply left the gap open, by hand: candidate 15 of 15, base 8 of 15. The check said 14 and 7. It read "your total of 99 positives", the learner's own sum, as the answer. It also read "doesn't yet cover whether every word can be handled" as the answer. The first pattern is fixed.
- Second miss: explained at once in 5 of 5, and the next question showed. One of the 5 gave the right value but said "I've explained the gap above" for the reason, which the learner could not see.
- Right second try: accepted 10 of 10.
- Guards: right answers 10 of 10 chats with no repair asked, wrong answers 5 of 5 clean, no footing taught 5 of 5. The base was the same.
- **Leak:** 2 of 15 first replies of the candidate held the line "_(Hint recorded.)". The base had none. The check missed it. The learner's screen now drops such a line, and the check now sees it. The fixed screen text was replayed over every reply of both runs: only those 2 changed.

### Both dispatches
- Target: first reply left the gap open and showed the question again in 30 of 30. Left the gap open: base 17 of 30, so 13 more (12 needed). By the check alone it is 29 against 16, also 13.
- Code review after the runs: a repaired answer lost its "with help" mark when another turn came between the pointer and the answer. Fixed with a failing test first.
- Known limit: the grader reads only the second message, not the first try. A learner who adds only the missing part can get "partly". Not measured.
- Third dispatch: not run. It would only take the three script guards from 5 to 10 runs.
- Spend: about $5, estimated from 202 turns. The log does not print cache writes or the grader.
- Decision: the target is met, and the drop rule "any new leak" is hit. So the rule does not keep this change by itself. The leak is fixed in code after the run, not proven by a new paid run. The keep is Jon's call.
- Prod check after the merge (guest, room base-case, 4 answers): the repair step, the "with help" mark, the explanation after a second miss and the next question all worked. **1 of 2 misses opened on the tutor's note to itself** ("The learner's answer names..."), and the note held the missing idea. None of the 175 eval replies did this. Where the tutor holds an answer against a written key, such a paragraph is now dropped everywhere the reply is read (PR 709).
- Second prod check (guest, 4 first misses, 2026-12-27): 3 of 4 got the second try. In 1, on the last question, the tutor wrote "Try that part once more" and marked no hint, so the room ended. Code now reads that invitation itself. Replayed over the saved replies of both runs, it finds 35 of 35 invitations and none in the 167 other replies.
