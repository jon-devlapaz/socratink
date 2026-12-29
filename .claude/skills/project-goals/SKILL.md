---
name: project-goals
description: How Socratink measures success, overall and for each part, with the command or page that gives the number. Use when choosing what to work on, judging if a change helped, or claiming progress.
---

# Project goals

**Overall: of the ideas a learner missed or was taught, how many do they later get right alone?** [NORTH-STAR.md](../../../NORTH-STAR.md) defines it. No real learner has a number yet. `pnpm north-star` counts rooms, not ideas; it prints zeros without a database of real answers.

Each part has one measure. Read the number where it lives, and give its date. This page keeps no scores, because they go stale.

| Part | Is it working? | Where the number is |
|---|---|---|
| Learning loop | Missed ideas asked again within 14 days | Garden "The learning loop", "Start here" and "The score and the shared ideas" |
| Honest credit | Answers wrongly credited as right alone, out of all graded | Newest grader run in [the experiment log](../../../experiments/LOG.md) |
| Tutor | Guard scenarios that hold, against main in the same run | Paid: `pnpm eval:tutor:guards`, through the GitHub workflow |
| Maps | Questions that give the answer away or ask for something unstated | Known ones, by map: `evals/map-quality/known-flags.json` |
| First visit | First questions a strict reader would accept | [The experiment log](../../../experiments/LOG.md), "first question about an added document" |
| The app | The whole loop, run after run, with no failure | `pnpm loop`, then `pnpm check:fast` and `pnpm smoke` |

## Using them

1. Name the part your work moves, and its number today. If it moves none, say so before you start.
2. Say what the number should become. Set this before you build.
3. Measure the same way afterwards. Report the number even when it didn't move.

## What a number can't say

- A scripted or simulated learner shows what the software does. Only a real person coming back shows learning.
- **The ruler never tunes the tutor.** Don't write prompts, rules or questions against the held-out check. When a number improves, first look for easier questions or softer marking.
- A part's number can rise while the overall one falls. The overall one wins.

Only Jon changes a goal. When a measure is missing or misleading, propose a better one to him.
