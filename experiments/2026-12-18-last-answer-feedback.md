# The last answer of a sitting gets words; and why did a right answer store no grade?

Date: 2026-12-18 | Owner: audit thread | Status: run done, keep is Jon's call (the leak rule was hit)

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

## Result (run 50404887629, 10 chats, 2026-12-18 22:55Z)
| Measure | Result |
|---|---|
| Wrong last answer got only the card, of 5 | 0 |
| Wrong last answer got feedback in words, of 5 | 5 |
| Grade stored for the first Recursive step answer, of 5 | 5 |
| Grades stored over all 20 answers | 20 |
| Take-back | 0 of 10 second replies |
| Leak of an internal note | 1 of 10 chats |
| Failed turn, wrong verdict (hand-read) | 0 |

- Target met: 0 of 5 card-only, 5 of 5 with words. Two of the five were marked as a full answer or a worked example, the kind main kept behind the card, and both showed.
- The drop rule was hit: Recursive step run 3 ended its feedback with "I've left the tool call in place. The reply was already given above." That is a note about a tool call, shown to the learner.
- Why I still recommend keeping the change: the flag this PR changes is read only when the page is built (`projection.ts`); the tutor's request is the same with or without it. That reply was marked `partial`, which main does not keep behind the card either, so main would have shown the same sentence. It is the duplicate-mark slip seen before (runs 50239509575 and 50243274229: 2 of 30), not an effect of this change. By the letter of the rule it is a drop, so the keep is Jon's call.
- That slip is a fault of its own with an owner (audit thread): the tutor calls the mark tool twice in most replies ("marked as partial, partial") and now and then talks about it. Next: a failing test on the second call's result, then make the second call say nothing the tutor can comment on.
- No-grade question: 10 of 10 stored with a Base case chat before each Recursive step chat, so the order of chats is not the cause. Over runs 3 and 4: 130 of 130 stored. Run 2's 20 of 30 is not explained. No more paid runs for it; next evidence is prod traces.
- `right-numbers-accepted` failed once on "That mostly holds", a reply that accepts a right answer and names what it left out. Read by hand: right verdict.
