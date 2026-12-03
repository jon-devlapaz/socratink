# Map rail

Once a conversation has a skill map, the map stays in view beside the conversation: a rail in the left margin from 70rem (1120px) wide, and a strip under the header below that. Each is one button that opens the full map. The rail shows the goal as its title, then every room goal first with the map page's marks (cleared, open, checked, here, help); only named rooms past the goal carry text, and unexplored rooms are marks only. The strip shows the room the learner is in, one pip per room (foundations first) and a chevron. No count shows; the count is in the accessible name. After a reply, the latest change shows under its own room: "Cleared", or "Last answer: with help" (the strip drops "Last answer: "). It stays until the next change (2026-12-03 "looks like ChatGPT" review, cut to few words after Fable's critique).

## Sub-features

- No rail or strip before a map exists.
- Only one of the two shows at a given width.
- A fresh load shows no news; news comes from the difference between two reads of the map in the same tab.
- A cleared room wins over a new mark.
- The strip pushes the conversation down (`--stage-top`), so no turn starts under the header.
- Both buttons are named "Open your full map. N of M rooms cleared. You are in X." plus the news; the count is left out while no room is cleared.
- No "Your map is ready" line under the reply: the rail or strip is the cue.

## How to get to it (user POV)

Run the server with `SOCRATINK_SKILL_MAP=1`. Talk with the tutor until it draws a map. The rail or strip appears after the reply that drew it. Each later reply reads the map again, and again at 8, 20, 45 and 90 seconds.

## Driving it with learner.mjs

Launch with `SOCRATINK_SKILL_MAP=1 node .claude/skills/verify-socratink/control.mjs launch`, then run `journeys/map-rail.mjs`. At 1440x1080 and 390x844 it sends one message, seeds a five-room map with three answers, reloads, then seeds a fourth answer (Base case clears) and sends a message, then seeds an aided answer and sends another. It checks the news text each time, that the conversation starts below the header, and that the rail or strip opens the map page.

## Gotchas

- The journey seeds checks, so it proves the page, not the judge. With the scripted model the judge's own calls store nothing.
- News stays until the next change, so a reload clears it.
