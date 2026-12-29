---
name: project-goals
description: How Socratink measures success, overall and for each part, with the command or page that gives the number. Use when choosing what to work on, judging if a change helped, or claiming progress.
---

# Project goals

**The outcome:** can the learner recall, apply, explain and defend an idea later, without AI? [NORTH-STAR.md](../../../NORTH-STAR.md) defines it. Nothing in the app measures all four yet.

**What we can count today:** `pnpm north-star`. It starts from rooms where the learner had help, not from every miss. Report `helped`, `triedLater` and `rightLater`, for both views of help. No later attempt means unknown, not wrong. The command reads stored answers and can't tell a real learner from a test.

Each part has its own measure. Read the number where it lives, and give its date and its limits. This page keeps no scores, because they go stale.

| Part | Is it working? | Where the number is | Watch out for |
|---|---|---|---|
| Learning loop | Missed ideas asked again within 14 days | Garden "The learning loop", "The score and the shared ideas" | It measures what the code asks, not what anyone learned |
| Honest credit | Judgments that credit an answer the learner didn't give alone, or credit it to the wrong room | Newest grader run in [the experiment log](../../../experiments/LOG.md) | Read the live model's side, not the rejected candidate's |
| Tutor | Guard scenarios that hold, against `main` in the same run | Latest run in [the experiment log](../../../experiments/LOG.md). For a new one in an agreed plan: `pnpm eval:tutor:guards --ref <branch> --compare main` | Three guard runs don't prove a teaching change. That needs [the template](../../../experiments/TEMPLATE.md) |
| Maps | Questions confirmed unfair by a reader | Unknown. `evals/map-quality/known-flags.json` lists what a checker flagged, fair questions included | Never remove a question to shorten that list |
| First visit | Opening questions a careful reader would accept | [The experiment log](../../../experiments/LOG.md), "first question about an added document" | A model marked those, not a person |
| The app | The whole loop, run after run, with no failure | `pnpm loop`, then `pnpm check:fast` and `pnpm smoke` | It uses a scripted tutor |

## Using them

1. Name the part your work moves and its last known number. If there is none, write "not measured". Nothing here approves a paid run: `AGENTS.md` says how those start.
2. Say what the number should become before you build.
3. Afterwards, measure the same way if a free or already agreed run can do it. Report the number even when it didn't move.

## What a number can't say

- A scripted or simulated learner shows what the software does. Only a real person coming back shows learning.
- **The ruler never tunes the tutor.** Never use the questions or answers from the held-out check, or from a room's own next-day check, to tune a prompt, note, grader or gold set. [PEDAGOGY.md](../../../PEDAGOGY.md) has the rule.
- When a number improves, first look for easier questions or softer marking. A part's number can rise while the outcome doesn't. The outcome wins.

Only Jon changes a goal. When a measure is missing or misleading, propose a better one to him.
