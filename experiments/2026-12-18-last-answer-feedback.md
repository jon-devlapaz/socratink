# The last answer of a sitting gets words; and why did a right answer store no grade?

Date: 2026-12-18 | Owner: audit thread | Status: planned

## Question
After PR 598, does a wrong answer to the last written question still get only the "See it / Try once more" card? And does the right first answer of the Recursive step replay fail to store a grade when a Base case chat ran before it, as in run 50391126918?

## Change
One code change: `keepsRevealBack` is false for the answer that ends a sitting (`src/learning/step.ts`). No tutor note changes.

## Base and candidate
- Base: main at fcace50, measured in run 50395792518 (the `pairing` side is main's request since PR 595).
- Candidate: PR 598 head.
- Commit at pre-registration: this commit.

## Base score now
Run 50395792518, `room-replay-recursive-step`, pairing side: 15 of 60 wrong last answers got the card and no words. The same run stored a grade for the first answer in 120 of 120 chats. Run 50391126918 stored none in 20 of 30 and never graded that answer correct.

## Scenarios and runs
- Target scenarios: `room-replay-base-case` and `room-replay-recursive-step`, in that order, 5 runs each, candidate only, one dispatch. Run 50391126918 ran a Base case chat before each Recursive step chat; run 50395792518 did not. That order is the one difference found between the two runs.
- Guards: no leak, no failed turn, no take-back, verdicts right, all read from the same 10 chats.
- Runs: 5 chats hold a wrong last answer. That is too few to measure a rate. The change is in code, not in the tutor: with it, code never hides that reply, so one card-only reply in 5 means the cause is not the one fixed.

## Measures
- Card-only replies to the wrong last answer, of 5, by hand-read of the transcripts ("(no text)" with a reveal-consent card).
- Failed grades on the first Recursive step answer, of 5, with the printed `problems` read.
- The hand-read decides.

## Keep rule
- Keep PR 598 if: 0 of 5 card-only replies, and every one of the 5 wrong last answers gets feedback in words.
- Drop if: any card-only reply, any new leak or failed turn, or a wrong verdict.
- No-grade question, no keep rule: if a grade fails, record the `problems` and write the failing test from them. If none fails in 5, the order of chats is not the cause; say so and stop paying for this question until prod traces show it.

## Spend cap
- Provider and model: Anthropic, claude-sonnet-5-5.
- Expected cost: under $1 (10 chats of 2 to 3 turns).
- Hard stop at: this one dispatch.
