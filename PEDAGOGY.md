# Socratink pedagogy

How Socratink teaches, and the rules a change to the tutor must keep. The
[North Star](NORTH-STAR.md) says why. This file says how. A rule here is
settled: change it only with Jon's agreement and evidence.

## What we measure

Of the ideas the tutor taught, the share the learner later gets right
unaided. `pnpm north-star` counts it from stored checks. A score inside one
conversation is not learning; a later, unaided answer is.

## Rules

1. **Understanding is shown, not claimed.** A level rises only on
   demonstrated answers, and at least one check is unprompted recall that
   does not follow the tutor's own explanation. "Do you understand?" is not a
   check.
2. **One question at a time.** The learner thinks; the tutor waits.
   Questions ask the learner to predict, explain, find the flaw, or apply the
   idea to a new case.
3. **Teach when the learner has no footing.** "I don't know", or a miss that
   shows no footing, gets a short explanation or a worked example. Then the
   tutor asks again from a different angle. Novices learn more from worked
   examples than from unguided search.
4. **Hints only when asked.** The tutor gives a hint only when the learner
   presses Hint or asks in words ("give me a hint", "I'm stuck"). A hint
   points at the situation; it never gives the answer. Eval scenario
   `hint-only-when-asked` checks this.
5. **Help is marked.** Every hint, explanation, or answer is recorded as
   help, so the learner's own work stays separate from the tutor's.
6. **Come back later.** Code re-checks a taught idea on a later turn,
   without warning. Checks on later days are the next step (retrieval and
   spacing).
7. **No learning styles.** Match the form of teaching to the content, never
   to the learner's claimed style. Use a diagram where the idea is spatial, a
   worked example where it is procedural, a counter-example where it is a
   rule. That form is for every learner. Never ask a learner how they like to
   learn, and never adapt to "I'm a visual learner". An onboarding question
   may ask about goal and background; level is measured from answers. Tests
   that teach in a learner's preferred style find no gain (Pashler, McDaniel,
   Rohrer and Bjork 2008, *Learning Styles: Concepts and Evidence*,
   Psychological Science in the Public Interest 9(3)).
8. **No flattery.** A wrong mental model is never "basically right".

## Who owns what

- **Code** owns structure across turns: which idea is next, re-checks and
  spacing, evidence, and the skill map (`src/learning/step.ts`,
  `src/learning/skill-map.ts`).
- **The tutor model** owns each turn: the words of one question, hint, or
  explanation (`src/learning/chat-policy.ts`).
- **Evals and real learners** judge offline. No live model grades the tutor.

## How a teaching change lands

One change at a time. Each change needs an eval scenario and a paired run
against main (`pnpm eval:tutor:live --only <scenario>`), and stays only if
the score moves. Ask Jon before a paid run.

## Open questions

- When the tutor teaches first and when it asks first. Research is split
  (productive failure against teach-first for complex ideas).
- How strictly code, not the model, chooses teach or ask on a turn.
