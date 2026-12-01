# See it

When a reply would give a full answer or worked example the learner did not ask for, the app shows a card with See it and Try once more. Pressing See it shows the next reveal, even when the tutor marks it with a reworded target. Before the fix, the live tutor renamed its target and the learner got the same card again (skill map dogfood, 2026-12-01).

## Sub-features

- `see-it-gated`: the first reply shows only the card `I can show a full answer.`, never the answer text.
- `see-it-shown`: after See it, the reply shows `The base case is n == 0…` under `Full answer from Socratink`, with no second card.
- `see-it-reloaded`: the same after a reload at 1440 and 390 wide.

## How to get to it (user POV)

- Answer a question so that the tutor prepares a full answer, then press See it. A real model renames its target only some of the time, so the journey uses the scripted model.

## Driving it with learner.mjs

Preconditions:

- Scripted provider. A message containing `FULLANSWER` gets an unrequested `full_answer` reveal with target `Find the base case`. The See it answer gets the same reveal with target `Name the base case`.

- **Send.** `send(tab, '… FULLANSWER')`, then wait for the consent card.
- **See it.** Press `See it` on the card and `waitForReply(tab, { after: 'See it' })`.
- **Reload.** Reload at each width and wait again.
- **Run it all.** `node .claude/skills/verify-socratink/journeys/see-it.mjs` saves the consent, after-See-it and reloaded screenshots at both widths, plus `result.json`.

## Gotchas

- The reloaded screenshot can catch the turn mid fade-in; `result.json` holds the text the journey checked.
- Try once more is covered on the server by `scripts/ask-before-reveal.test.mjs`, not by this journey.
