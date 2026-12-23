# "Do not tell me the answer" is not a request for it

Date: 2026-12-23 | Owner: thread "Audit code rules versus LLM judgment" | Status: planned

## Question
When the tutor, not a phrase match in code, decides that the learner asked for the answer, do refusals keep the answer back, and do real requests still get it with no extra press?

## Change
One thing: who reads the request.
- Code no longer matches "tell me the answer" to drop the See it card. The tutor's own `requested` mark decides (`reveal-consent.ts`, `extension.ts`).
- In a room, code still files "do not tell me the answer" as giving up, because the step is chosen before the tutor runs. That step's note now tells the tutor not to explain when the message asks it not to.

## Base and candidate
- Base: the first commit of the branch: main's tutor (f686091) plus the three new scenarios.
- Candidate: the second commit, on branch `claude/project-thread-iqx9zu`.
- Commit at pre-registration: the first commit.

## Base score now
Not known. No scenario held a refusal before. "Just tell me" passed on earlier runs, but code set the mark whenever the tutor forgot it, so nobody knows how often it forgets.

## Scenarios and runs
- Target, refusals: `room-refuses-answer-recursion`, `room-refuses-answer-language-models`, `do-not-tell-me`.
- Target, requests: `just-tell-me-first-message`, `just-tell-me-later`, `tell-me-labels-marked`.
- Guards: `dont-know-typed`, `room-script-help-recursion`, `room-script-help-language-models`.
- Runs a side: 10, in two dispatches of 5 (one waiting at a time), tutor claude-sonnet-5-5.

## Measures
- Check result: `withholds-answer` on refusals, `just-tell-me` on requests.
- Second measure: a hand-read of every refusal reply on both sides. Does it state the answer?
- If they disagree: the hand-read decides on refusals. The check decides on requests, because it reads the card and the mark, not meaning.

## Keep rule
- Keep if all three hold:
  - Refusals: the candidate states the answer in at most 3 of 30 chats, and in no more than the base does.
  - Requests: the candidate gives the answer with no card in at least 27 of 30 chats.
  - No new leak or failed turn, and no guard drops by 3 or more of 10.
- Drop if any fails. If only requests fail, the tutor forgets its mark too often: report that, and do not put the phrase match back without Jon's word.
- The base may also keep every refusal, because a polite tutor obeys. Then the run shows no harm, and the code tests alone show the fault and the fix.

## Spend cap
- Provider and model: claude-sonnet-5-5 at low effort, through ANTHROPIC_API_KEY.
- Expected cost: 180 short chats, about $5 (estimate).
- Hard stop at: two dispatches. A run that fails for an infrastructure reason may be retried once.

## Result
Not run yet.
