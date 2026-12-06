# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Adults who want to understand a topic, not only get an answer: self-learners and students working through foundational ideas (recursion, base rates, ethics). NORTH-STAR.md names them: "people who seek understanding in an era of cognitive surrender." They come alone, on a phone or laptop, in short sessions, and return days later. Today the only user is Jon, dogfooding. There are no outside learners yet.

## Product Purpose
Socratink exists to make "people who think independently, speak clearly, and can hold their own in a hard conversation" (NORTH-STAR.md).

Today it is one learner and one conversation. A tutor finds what you already know, then teaches mostly by asking: predict, explain, find the flaw, apply the idea somewhere new.

Success is not in-session correctness. It is the share of taught ideas the learner later gets right unaided (`pnpm north-star`). "The summit isn't a score. It's a conversation where you show what you understand, unaided."

The bar for "learned" has four parts: recall it unprompted, apply it somewhere new, defend it under challenge, explain it plainly. The product is not finished until it can check all four. Studying a miss (candidate rule 9) is the first step toward "defend under challenge": the learner finds the flaw in their own idea before the tutor names it.

## Positioning
Most AI tutors are judged inside the session. Socratink is judged after it: on what you can do alone, days and weeks later.

It can make that claim because code, not the model, keeps the record. Every hint, explanation and answer is marked as help. A level rises only on the learner's own answers. Socratink says only what the learner has shown. A tutor that gives the answer on request cannot truthfully say the same.

The claim is a method, not a result. Socratink has no outcome data yet.

## Operating Context
- A learner starts from a library of curated course maps (sources: Harvard CS50, Yale PSYC110, Sandel's Justice), then answers three placement questions. Code writes the room opening.
- Free-text topics are a fallback. Guests get 20 turns, then sign in with Google or GitHub.
- The tutor asks one question at a time. A hint comes only when the learner asks for one.
- Code brings a taught idea back unannounced. The schedule in `src/learning/check-schedule.ts` is about a day, a week, then a month.

## Capabilities and Constraints
- The eight tutor rules in PEDAGOGY.md are settled. Changing one needs Jon's agreement and evidence.
- Code owns structure across turns: the skill map, which idea is next, spacing, the evidence record. The model owns the words of one turn. No live model grades the tutor.
- Tutor changes ship one at a time, each behind a paired eval run. Expect small gains.
- Learner-facing copy never names a model provider.
- The long arc has three stages (NORTH-STAR.md). Only the first exists.
  1. One learner, one conversation. In build now.
  2. Speaking to an audience. Not started.
  3. Arguing a case with other people. Not started.
- "One learner and one conversation has to work first." "Works" means the north-star measure holds up with outside learners.
- Candidate rule 9, "Study the miss" (PEDAGOGY.md candidates, PR 407, **Mixed** evidence). When a wrong answer comes from a model the learner holds, the learner runs that model on a case where it fails, then says in their own words what was wrong, before the next idea. The tutor asks for steps, never "why did you think that?". Skipped after a no-footing miss or a Hint press. Not settled: it lands only if a paired eval keeps it.
- Undecided: teach first or ask first (PEDAGOGY.md, open questions).

## Brand Commitments
- Name: Socratink. Line: "Think deeply. Speak clearly. Seek truth."
- Voice: plain, short, calm. Feedback is about the task, never praise for the person.
- A miss is something to study, not something to brush past or apologise for.
- No gamification: no streaks, badges or points.
- Binding visual constraints from Jon: yohaku (generous, intentional empty space) and Kinetik UI in plain CSS. DESIGN.md records the system.

## Evidence on Hand
- NORTH-STAR.md. PEDAGOGY.md, with each rule rated by the published research behind it: 8 settled rules, plus candidate rule 9 in PR 407.
- Three curated maps in `src/learning/curated-maps/`.
- Simulated-learner runs and tutor evals. Jon's own sessions.
- Absent, and not to be invented: outside learners, learning results, testimonials, customers, partners, usage numbers. The cited research supports the method. It is not evidence about Socratink.

## Product Principles
1. **Shown, not claimed.** Progress moves only on the learner's own answers. Rules out "Do you understand?", self-rated mastery, and progress for time spent.
2. **The later answer is the measure.** A good session proves nothing until the idea comes back unaided. Rules out engagement targets, streaks, and celebrating in-session scores.
3. **Your thinking stays your own.** Help is marked and kept apart from your work. Rules out answers on request, unasked hints, and help that counts as mastery.
4. **Code owns structure, the model owns the turn.** Rules out letting a model decide what was learned or grade itself.
5. **Earn the next stage.** Rules out building audience or debate modes before one conversation works.

## Accessibility & Inclusion
Phone first: 44px tap targets, readable at large text sizes, reduced motion respected, light and dark themes. The form of teaching follows the content, never a claimed learning style (PEDAGOGY.md rule 7).
