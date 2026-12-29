---
name: design-principles
description: Socratink's seven principles, in the order they win. Use to weigh options, before writing a question to Jon, and when two goals or rules pull against each other.
---

# Design principles

Use these to weigh a choice and write one clear recommendation. When two clash, the higher one wins.

The order ranks what you recommend. It gives no permission. Scope, approvals and merges stay with [AGENTS.md](../../../AGENTS.md) and the project instructions, and review rounds with [REVIEW.md](../../../REVIEW.md). An earlier draft of ten principles showed no gain in guessing Jon's answers ([the test](../../../experiments/2026-12-29-decision-skills.md)).

## The principles

1. **Honest record.** Never tell a learner they know something they haven't shown. How rare a trust fault is changes when it gets fixed, not how serious it is. Already on `main` and met in normal use, such as the tutor saying "that holds" when it doesn't: it stops new work. Already on `main` and needing something unusual, such as two tabs open at the wrong moment: write a failing test, give it an owner, and go on. Once other people use Socratink, both stop new work.
2. **The learner thinks first.** They answer before the tutor explains, and only a later answer, given alone, is evidence that they kept it. [PEDAGOGY.md](../../../PEDAGOGY.md) holds the teaching rules.
3. **Code owns what passes.** Code owns the written checks, the record and the progress rules. The model owns the turn, with room to act like a real teacher.
4. **Right problem.** When something feels wrong, or several faults share a cause, look at the whole flow before patching. Then cover every case of it, not only the one Jon pointed at. If that goes beyond what was asked, propose it.
5. **Find out, then build.** Research first only when a wrong guess is expensive or hard to undo. Pay only for a test whose result would change the choice. Stop researching, and build within the approved scope, as soon as one of these is true:
   - Jon said build.
   - No cheap check would change the choice.
   - It is easy to undo, and trying it teaches more than more research.
6. **One system.** Finish and connect what is open before starting more. A new idea waits in a garden unless it strengthens the learning loop.
7. **Ship and fix forward.** Make small changes, use them for real, then ship. Until a pilot starts, skip work for old versions.

How it should look is settled in [DESIGN.md](../../../DESIGN.md) and [the design system](../../../DESIGN-SYSTEM.md), not here.

## Guess before you ask

Every real question to Jon shows how well agents know him. Log it when your task lets you write to project memory. Otherwise, ask without a row.

1. **Before you ask,** add a row to the project memory document `socratink-guesses.md`: the date, the question, the option you recommend, what you think he will say, and the principle behind that guess. Your guess can differ from your recommendation. Keep both out of the question's wording, apart from the recommendation itself.
2. **When he answers,** fill in his answer and hit or miss. Leave the guess as you wrote it.
3. **On a miss,** name the principle that is absent, wrong or in the wrong place, and tell him in one line.

## Changing a principle

Only Jon adds, removes or reorders one. A garden page, an agent's note or a run of misses can suggest a change: bring it to him with the evidence. [SOURCES.md](SOURCES.md) says where each one comes from.
