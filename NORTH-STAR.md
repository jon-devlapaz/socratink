# Think deeply. Speak clearly. Seek truth.

**Can the learner think, explain and defend an idea later, without AI?**

AI makes answers easy to get. An answer can solve today's problem and leave you no better at the next one.

An explanation can feel clear while it is on screen. Take it away. Days later, can the learner:

- **Recall** the idea without a hint?
- **Apply** it in a new situation without being told which method to use?
- **Explain** why it works in plain words?
- **Defend** it against a fair objection, or revise it when the evidence changes?

A learner who can multiply percentages may still choose the wrong group. Ask which people belong in the denominator and why. A correct number alone cannot tell us.

## What we can count today

`pnpm north-star` reports **rooms, not ideas or people**. For each room on a learner's map:

1. `helped`: start at the first answer marked as helped. Guidance and direct teaching both count. Since 30 December 2026 every answer given while working with the tutor is marked so.
2. `triedLater`: count the room once if the learner makes a qualifying attempt at least **12 hours** later by default. It must be unaided, not placement, and free response or reasoned, not a bare choice.
3. `rightLater`: was the **first** such attempt correct? A later correction does not replace a wrong first attempt.

Report all three counts. `rightLater / triedLater` describes success among attempts. `triedLater / helped` describes coverage, including rooms too recent to retest. No attempt means unknown, not wrong. Neither ratio measures transfer. Compare the graded and code-detected views of help; neither is ground truth.

Keep three clocks separate:

| Decision | Rule | Source |
|---|---|---|
| Report a later attempt | From first helped answer; threshold configurable | [Count](src/learning/taught-then-right.ts) |
| Earn level 4 | At least two qualifying correct answers spanning **20 hours**, including unprompted free recall. Clearing also depends on the map; the goal clears by the same rule, once every other room is cleared. | [Progress](src/learning/skill-map.ts) |
| Schedule a check | From last answer; gaps by rung: **1, 1, 7, 30 days** | [Schedule](src/learning/check-schedule.ts) |

## What would change our confidence

Establish prior knowledge. Later, outside the app, give a different problem without notes, hints or AI. Score the four abilities separately. Record missed assessments, prior exposure and voluntary returns separately from booked follow-ups. A small pilot can reveal failures; it cannot establish a causal benefit.
