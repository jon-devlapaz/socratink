# In a room, a reply that has its words and its mark ends there

Date: 2026-12-18 | Owner: audit thread | Status: planned

## Question
Does ending a room turn after the tutor's words and its mark stop the second mark and the stray sentence about a tool call, without cutting a reply short?

## Change
One code change: in a room step where Socratink shows what comes next, a round that holds only `mark_reveal`, after the tutor wrote words in that turn, ends the turn (`src/server/durable/extension.ts`). No tutor note changes.

## Base and candidate
- Base: main at 6537d20, measured in runs 50395792518 and 50404887629.
- Candidate: this branch.
- Commit at pre-registration: this commit.

## Base score now
- Marked replies that show the mark twice or more ("marked as partial, partial"): every marked reply read in runs 50395792518 and 50404887629.
- A sentence about the tool call shown to the learner: 1 of 10 chats in run 50404887629 ("I've left the tool call in place. The reply was already given above."), and 2 of 30 in runs 50239509575 and 50243274229.

## Scenarios and runs
- Target scenarios: `room-replay-recursive-step` (a wrong answer, so the tutor marks) and `room-script-wrong-recursion` (wrong answers on every written question, with See it presses), 5 runs each, candidate only, one dispatch.
- Guards, read from the same chats: verdicts right, no take-back, grades stored, no failed turn, each reply ends on the written question or the ending.
- 10 chats cannot measure a 1 in 10 slip. The double mark is the measure: it shows in nearly every marked reply on main, and the change removes its cause in code.

## Measures
- Marked replies with one mark, of all marked replies, from the transcript lines "marked as ...".
- Hand-read of every marked reply: is it whole, or cut off before its explanation? A reply that is only a lead-in ("Let me explain.") counts as cut.
- Any sentence about a tool, a note or bookkeeping.
- The hand-read decides.

## Keep rule
- Keep if: every marked reply after the tutor's own words shows one mark, no reply is cut off, and no sentence about a tool shows.
- Drop if: any reply is cut off, any new leak or failed turn, or a wrong verdict.
- A reply that marks before it writes still gets a second round by design; it does not count against the change.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5.
- Expected cost: under $2 (10 chats, up to 7 turns).
- Hard stop at: this one dispatch.
