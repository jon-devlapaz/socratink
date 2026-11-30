# Skill map

A conversation with a skill map shows a quiet **Map** button in the header. It opens a full-screen map: the learner's goal on top, foundations at the bottom, each room cleared, open, locked or unexplored, ochre marks where they had help, the trail in ink, and a details section for the chosen room with its level in the skill's words (#290 slice 2). Unexplored rooms past the frontier show no name.

## Sub-features

- No Map button before a map exists.
- Summary line: rooms cleared out of total, and open doors.
- Each named room is a button whose label reads its title, state, level and help, goal first; an unexplored room reads "Unexplored room".
- Choosing a locked room says which rooms open it.
- Escape closes the map and returns focus to the Map button.

## How to get to it (user POV)

The map is drawn beside the tutor after a turn, only when the server runs with `SOCRATINK_SKILL_MAP=1`. The learner taps **Map** in the header.

## Driving it with learner.mjs

Launch with `SOCRATINK_SKILL_MAP=1 node .claude/skills/verify-socratink/control.mjs launch`, then run `journeys/skill-map.mjs`. It sends one message, seeds a nine-room map and checks into the run's SQLite database for that conversation, reloads, and drives the map at 1440x1080 and 390x844.

## Gotchas

- The journey seeds the map, so it checks the page, not the judge. With the scripted model the judge's own calls fail and store nothing.
- The header looks for a map when a reply settles and once more 8 seconds later. A map drawn later shows after the next turn or a reload.
- Levels rise one step per counting check, so a seeded room needs four counting answers to clear.
