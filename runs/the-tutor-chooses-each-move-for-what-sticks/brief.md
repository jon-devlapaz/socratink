# Change brief: the tutor chooses each move for what sticks

## Problem and outcome

Today the tutor model decides almost every teaching move from a long prompt: when to diagnose, when to teach, when to hint. Code owns only an in-session re-check (`src/learning/step.ts`) and labels for spaced checks (`src/learning/check-schedule.ts`). The research brief (https://claude.ai/artifact/5jhE8BSBwm9B2XuZtAt6Wt) and two Fable attacks (`/mnt/project-files/tutoring-research-2026-12-05/`) agree: code should choose the move from the skill map and an event log, and the model should only write the words.

**User story (the "Chinese room").** From the outside, it feels like a real tutor. Jon types "tides". The tutor asks one question he can try. He guesses wrong, so it gives one nudge. He is still lost, so it teaches the idea in a few sentences and asks him to use it. A few answers later it asks about tides again, with no help. The next morning, before anything new, it asks about tides once more with no help. When he gets it right, the room moves toward cleared. He never feels quizzed for its own sake, and never lectured.

From the inside, every move came from code reading the map and the events. The objective is the north star: **of the ideas the tutor taught, the share the learner later gets right with no help.** Help never counts as evidence.

## Acceptance criteria

1. The story evals pass: `pnpm eval:loop`, 11 beats, then the file moves to `evals/loop/stories.test.ts` so `pnpm check` runs it. Today 4 pass and 7 fail; the failing beats are the work.
2. `decide()` (`src/learning/decide.ts`) is the only place a move is chosen, and its move reaches the tutor as the step note.
3. Slice 1, due checks first: a session for a learner with a due room opens with an unaided re-check of the most overdue room. Checked in a real browser with verify-socratink.
4. Slice 2, miss ladder: first miss on a room gives a nudge; a second miss or "no idea" gets teaching; right after teaching, one use-it question, which never counts as evidence. A side question does not move the miss count.
5. Each teaching change passes a paired paid eval vs main, 10 runs a side, on Jon's approval, with the keep rule written before the run.
6. `pnpm check` passes.

## Constraints and exclusions

- Must: topic and skill map stay the grounding primitives; every move names a room.
- Must: help is never evidence; only later unaided answers clear a room.
- Must: one teaching change at a time (pacing rule).
- Must not: put a decision model (Jev) in the turn path in this run. Shadow logging only, after Jon decides on sending learner text to Typesafe (`src/server/skill-map-judge.ts:25` promises learner text goes only to the conversation's own model).
- Must not: change schemas (room ids on reveals and checks) without Jon's OK (AGENTS.md).

## Approach

Eval first. `evals/loop/stories.ts` holds the story as beats: an event log plus the move a good tutor makes next. `decide()` starts as a baseline that mirrors main's rules today, so the red beats show exactly what is missing. Each slice turns a group of beats green, then wires `decide()` into the turn and runs the gates.

1. Slice 1: due checks first (beats `opens-with-due-check`, `most-overdue-first`, `nothing-due-asks`).
2. Slice 2: miss ladder (beats `first-miss-nudges`, `second-miss-teaches`, `no-idea-teaches`, `use-it-after-teach`, `side-question-keeps-place`).
3. Later run: Jev in shadow after the reply, logged beside the Sol grade; live only if it passes Fable's rule (120+ real turns, 30+ per class, p95 under 400 ms, 0 flips on 10 injection items).

**Open question for slice 2:** where the grade of the current answer comes from. Grading runs after the reply today (`src/server/durable/engine.ts:126`). Until a grade-before-reply exists, the ladder can use only signals code already has: "no idea" text, a Hint press, and the stored grade of the previous answer (one turn late).

## Risks and verification

- Simulated learners do not forget, so paid evals cannot see the north star. Real signal comes only from Jon's dogfood counts.
- A wrong map makes a wrong lesson once code obeys it. The learner can override.
- Step notes fold into the leading system message, and the tutor may skip a step (`step.ts:72`). The eval must check the tutor followed the move.
- Verification: story evals, `pnpm check`, verify-socratink for slice 1, paired paid eval for slice 2, Jon's dogfood counts.
