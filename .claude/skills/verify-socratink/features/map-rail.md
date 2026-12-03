# Map rail

Once a conversation has a skill map, the map stays in view beside the conversation: a rail in the left margin from 70rem (1120px) wide, and a strip under the header below that. The rail shows the goal room's name, rooms cleared out of total, every room goal first with the map page's marks (cleared, open, checked, here, help), and "Open full map". The strip shows the room the learner is in, the count and one pip per room, foundations first; tapping it opens the map. After a reply, a fresh answer mark ("Last answer in The call stack: with help.") or a cleared room ("Base case cleared. New door: Recursive case.") shows in the rail, and in the strip for six seconds (2026-12-03 "looks like ChatGPT" review).

## Sub-features

- No rail or strip before a map exists.
- Only one of the two shows at a given width.
- A fresh load shows no news; news comes from the difference between two reads of the map in the same tab.
- A cleared room wins over a new mark; the doors it opened are named.
- The strip pushes the conversation down (`--stage-top`), so no turn starts under the header.
- The strip's accessible name starts "Your map.", never "Open your map", which stays the ready line's name.

## How to get to it (user POV)

Run the server with `SOCRATINK_SKILL_MAP=1`. Talk with the tutor until it draws a map. The rail or strip appears after the reply that drew it. Each later reply reads the map again, and again at 8, 20, 45 and 90 seconds.

## Driving it with learner.mjs

Launch with `SOCRATINK_SKILL_MAP=1 node .claude/skills/verify-socratink/control.mjs launch`, then run `journeys/map-rail.mjs`. At 1440x1080 and 390x844 it sends one message, seeds a five-room map with three answers, reloads, then seeds a fourth answer (Base case clears) and sends a message, then seeds an aided answer and sends another. It checks the news text each time, that the conversation starts below the header, and that the rail or strip opens the map page.

## Gotchas

- The journey seeds checks, so it proves the page, not the judge. With the scripted model the judge's own calls store nothing.
- The strip's news fades after six seconds; screenshot within that window.
