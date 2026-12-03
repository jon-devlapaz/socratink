# Skill map

A conversation with a skill map puts a fine teal ring on the header's ink dot until the learner opens the map, and the menu gains a **Map** orb (no header button). It opens a full-screen map: the learner's goal on top, foundations at the bottom, each room cleared, open, suggested later or unexplored, ochre marks where they had help, the trail in ink, and a details section for the chosen room with the learner's answers there: one ink mark per answer (on your own, partly there, with help, not there yet), a plain sentence counting them, and when they last tried (#290 slices 2 and 3). No level appears anywhere until the grader passes its gold bar. Unexplored rooms past the frontier show no name. A room no answer has tested says "No answers here yet." Prerequisites are the tutor's guess, so nothing is locked: a later room says which rooms are suggested first.

## Sub-features

- No Map orb or ring before a map exists. A new map shows the ring and the map rail or strip (see map-rail.md); no ready line under the reply. The phone run opens the map from the strip. Opening the map clears the ring, also after a reload.
- Summary line: rooms whose next check has come ("Ready to check: X. Try it without help."), else the room the learner is working on ("Working on X.", or "Start with X." before any answer), then rooms cleared out of total once one is cleared.
- Each named room is a button whose label reads its title, state, answers and help, goal first; an unexplored room reads "Unexplored room".
- Choosing a room suggested later names the rooms suggested first, and says the learner can still go there now.
- A line under the summary says the map is the tutor's plan and changes as you learn.
- Escape closes the map and returns focus to the wordmark.
- Practice this room on an uncleared room starts a new conversation: the opener ("I want to practice ...") waits in the composer, and Map in its menu opens the same map.
- With skill maps on, the menu shows **Your maps** (saved maps, slice A): one plain line before any map, then one row per map the learner owns (title, "3 of 9 rooms cleared", or "4 rooms" while none is cleared, last active), latest first. A row opens that map, even one another conversation drew; a practice conversation adds no row.

## How to get to it (user POV)

The map is drawn beside the tutor once the tutor shows its first text skill map at the end of its diagnostic, only when the server runs with `SOCRATINK_SKILL_MAP=1`. The learner opens the menu (the wordmark) and taps **Map**.

## Driving it with learner.mjs

Launch with `SOCRATINK_SKILL_MAP=1 node .claude/skills/verify-socratink/control.mjs launch`, then run `journeys/skill-map.mjs`. It sends one message, seeds a nine-room map and checks into the run's SQLite database for that conversation, reloads, drives the map at 1440x1080 and 390x844, then taps Practice this room on Recursion on lists and checks the new conversation. It opens Your maps before seeding (empty line) and at the end (two rows, the second seeded two days back), and opens the older map from its row.

`journeys/check-due.mjs` seeds a seasons map with answers from past days and checks the come-back schedule: the summary names the rooms due, a due room says "Ready to check" and offers "Check this room", and other answered rooms name their next check date.

## Gotchas

- The journey seeds the map, so it checks the page, not the judge. With the scripted model the judge's own calls fail and store nothing.
- The header looks for a map when a reply settles, then again at 8, 20, 45 and 90 seconds.
- Levels rise one step per counting check, so a seeded room needs four counting answers to clear, and its right answers must span at least 12 hours (clearing needs separate days). Seeds space checks 12 hours apart.
