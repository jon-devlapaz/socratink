# Unknown tool

When the tutor calls a tool that Socratink does not offer (production saw `skill`), the harness answers it with an error and the tutor carries on. The learner sees only the tutor's reply: no tool row and no `<harness>` error text, while it streams, after it settles, or after a reload.

## Sub-features

- Live stream: the failed tool event does not draw a row.
- Settled and reloaded transcript: the saved dynamic-tool part does not draw a row.

## How to get to it (user POV)

Send any first message. The scripted model calls `skill` when the message contains `SKILLTOOL`.

## Driving it with learner.mjs

`CHROME_PATH=/opt/pw-browsers/chromium node .claude/skills/verify-socratink/journeys/unknown-tool.mjs`

## Gotchas

Needs the scripted provider. A real model calls an unknown tool only by chance, so report the journey as not run on other providers.
