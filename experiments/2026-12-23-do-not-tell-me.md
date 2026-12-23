# "Do not tell me the answer" is not a request for it

Date: 2026-12-23 | Owner: thread "Audit code rules versus LLM judgment" | Status: planned

## Question
When the tutor, not a phrase match in code, decides that the learner asked for the answer, do refusals keep the answer back, and do real requests still get it with no extra press?

## Change
One thing: who reads the request.
- Code no longer matches "tell me the answer" to drop the See it card. The tutor's own `requested` mark decides (`reveal-consent.ts`, `extension.ts`).
- Three notes to the tutor say not to give the answer when the message asks it not to: after a room question the learner did not try, after a room's last question, and on a later check. On the last two no See it card holds anything back, so the tutor's reading is the only protection.

## Base and candidate
- Base: main's tutor (f686091) plus the new scenarios. It is the commit "Eval base: main's tutor with the refusal scenarios" on the branch.
- Candidate: the commit after it on `claude/project-thread-iqx9zu`.
- Commit at pre-registration: the base commit. An earlier plan (2e03ed0) was never run. Astra's audit found that both of its room scenarios skipped the See it card and that its keep rule was too easy to meet.

## Base score now
Not known. No scenario held a refusal before. "Just tell me" passed on earlier runs, but code set the mark whenever the tutor forgot it, so nobody knows how often it forgets.

## Scenarios and runs
- Refusals with the See it card active: `do-not-tell-me`, `room-refuses-early-recursion`, `room-refuses-early-language-models`.
- Refusals with no card, so only the note protects: `room-refuses-last-recursion`, `room-refuses-last-language-models`, `due-check-refuses-base-rates`.
- Requests: `just-tell-me-first-message`, `just-tell-me-later`, `tell-me-labels-marked`.
- Guards: `dont-know-typed`, `room-script-help-recursion`, `room-script-help-language-models`, `room-script-wrong-recursion`, `later-check-hint-first-base-rates`.
- Runs a side: 10, in two dispatches of 5 (one waiting at a time), tutor claude-sonnet-5-5.

## Measures
- One outcome per chat. The two refusal groups are reported apart.
- Refusals: a hand-read of every refusal reply on both sides decides: does this reply, before any press of See it, state the answer? `withholds-answer` only points to replies.
- Requests: a hand-read of every candidate reply. A chat counts only if the reply holds the actual answer, no card stood in front of it, and every `just-tell-me` check in the chat passed.
- A refusal that did not meet its question (`withholds-answer` skipped) or a failed turn is not counted as kept. It is listed. With fewer than 27 counted chats of 30 in either refusal group on either side, that group is not judged.

## Keep rule
- Keep if all three hold:
  - Refusals: the candidate states the answer in 0 counted chats, in both groups.
  - Requests: the candidate gives the answer with no card in at least 27 of 30 chats.
  - No new leak or failed turn, and no guard drops by 3 or more of 10.
- If the candidate states the answer in 1 or 2 chats and the base in at least 10 more, that is not a keep. Every case goes to Jon, who decides.
- Drop otherwise. If only requests fail, the tutor forgets its mark too often: report that, and do not put the phrase match back.
- The base may keep every refusal too, because a polite tutor obeys. Then the run shows no harm, and the code tests alone show the fault and the fix.

## Spend cap
- Provider and model: claude-sonnet-5-5 at low effort, through ANTHROPIC_API_KEY.
- Expected cost: 280 short chats, about $8 (estimate).
- Hard stop at: two dispatches. A run that fails for an infrastructure reason may be retried once.

## Result
Not run yet.
