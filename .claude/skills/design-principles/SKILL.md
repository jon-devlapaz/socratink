---
name: design-principles
description: Socratink's seven principles, in the order they win. Use to weigh options, before writing a question to Jon, and when two goals or rules pull against each other.
---

# Design principles

Use these to weigh a choice and write one clear recommendation. When two clash, the higher one wins.

They advise. What an agent may decide alone stays as `AGENTS.md` and the project instructions say: on 32 past decisions, agents with these skills guessed Jon's answer no better than agents without them ([the test](../../../experiments/2026-12-29-decision-skills.md)).

## The principles

1. **Honest record.** Never tell a learner they know something they haven't shown. A trust fault already on `main` is Important, and stops new work, when someone would hit it in normal use, such as the tutor saying "that holds" when it doesn't. One that needs something unusual, such as two tabs open at the wrong moment, gets a failing test and an owner, and work goes on. Once other people use Socratink, both kinds stop the work. A fault that a pull request adds is judged by [REVIEW.md](../../../REVIEW.md), rare or not.
2. **The learner thinks first.** They answer before the tutor explains, and only a later answer, given alone, counts. [PEDAGOGY.md](../../../PEDAGOGY.md) holds the teaching rules.
3. **Code owns what passes.** Code owns the questions, the record and the pass rules. The model teaches, with room to act like a real teacher.
4. **Right problem.** When something feels wrong, or several faults share a cause, look at the whole flow before patching. Then fix every case of it, not only the one Jon pointed at.
5. **Find out, then build.** Research first only when a wrong guess is expensive or hard to undo. Pay only for a test whose result would change the choice. Build as soon as one of these is true:
   - Jon said build.
   - No cheap check would change the choice.
   - It is easy to undo, and trying it teaches more than more research.
6. **One system.** Finish and connect what is open before starting more. A new idea waits in a garden unless it strengthens the learning loop.
7. **Ship and fix forward.** Make small changes, use them for real, then ship. Until a pilot starts, skip work for old versions.

How it should look is settled in [DESIGN.md](../../../DESIGN.md) and [the design system](../../../DESIGN-SYSTEM.md), not here.

## Guess before you ask

Every real question to Jon tests these principles.

1. **Before you ask,** add a row to the project memory document `socratink-guesses.md`: the date, the question, the option you recommend, what you think he will say, and the principle behind that guess. Your guess can differ from your recommendation. Keep both out of the question's wording, apart from the recommendation itself.
2. **When he answers,** fill in his answer and hit or miss. Leave the guess as you wrote it.
3. **On a miss,** name the principle that is absent, wrong or in the wrong place, and tell him in one line.

If you can't reach project memory, ask without a row.

## Changing a principle

Only Jon adds, removes or reorders one. A garden page, an agent's note or a run of misses can suggest a change: bring it to him with the evidence. [SOURCES.md](SOURCES.md) says where each one comes from.
