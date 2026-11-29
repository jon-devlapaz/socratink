# Tool JSON as text

A tutor reply that writes a tool input as JSON text, instead of calling the tool, never shows that JSON to the learner. The app asks the tutor once to make the real call, so the learner sees a recorded hint in plain words. This holds after the reply settles and after a reload (#231).

## Sub-features

- `tool-json-as-text-settled`: the settled reply shows the hint (`Compare how tightly…`) and no text that starts with `{"`.
- `tool-json-as-text-reloaded`: the same after a reload, from the server's history.

## How to get to it (user POV)

- Open Socratink and ask for help. A real model writes a tool call as text only some of the time, so the journey uses the scripted model.

## Driving it with learner.mjs

Preconditions:

- Scripted provider. A message containing `MARKJSON` gets only a `mark_reveal` input written as JSON text. The app's correction gets the real `mark_reveal` call, then the hint.

- **Send.** `send(tab, 'Why does ice float? MARKJSON')`, then `waitForReply(tab)`.
- **Reload.** Reload the tab and `waitForReply(tab)` again.
- **Run it all.** `node .claude/skills/verify-socratink/journeys/tool-json-as-text.mjs` saves `settled.png` and `reloaded.png` and prints both texts.

## Gotchas

- This journey prints its result instead of writing `result.json`, and it runs at the default viewport only.
- The scripted model also answers `CARDJSON` with a `present_question` input written as text. No journey drives it yet; `scripts/durable-engine.test.mjs` and `scripts/present-question.test.mjs` cover both cases on the server (#164, #231).
