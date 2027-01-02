# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Adults studying a difficult idea on a phone or laptop. Start with someone who will soon need to explain it without their assistant. This is a target learner, not a verified customer segment.

## Product Purpose
**A lifelong learning instrument.** Aim for the relationship a reader has with
a Kindle: when there’s something to learn, this is the place they reach for.
The learner brings the subject. Their explanations and revisions become a
personal library. AI helps them think and leaves a visible record of its help.

Help one learner move from following an explanation to producing their own reasoning days later. The [North Star](NORTH-STAR.md) defines the four abilities and the limits of the current measure.

The [alpha mission](ALPHA.md) starts with one study card worth keeping. Preserve
the question, the learner’s words and their revisions together. Saving a card
records work. Only the learner’s answers can demonstrate understanding.

## Own your learning

- **Knowledge:** I can put the card away and explain the idea in a new situation.
- **Record:** I can find my original words, see what changed and ultimately take
  my work with me independently of Socratink. Reopening a card is the first
  proof of recovery, not a promise of portability.
- **Direction:** I choose the subject, depth and next question. The tutor can
  recommend a path. I can decline it without losing my place.

## Positioning
Use Socratink when you need to find out what you can still explain after the tutor is gone. The difference we aim for is a later independent attempt, not a better-sounding answer today.

## Operating Context
- Start from a goal in the learner’s words and a page of their own: notes, a doc or their project (Jon, 2027-01-01). There is no library (Jon, 2026-12-31). Diagnose before teaching. A first guess shows prior knowledge, not learning gains.
- A room names an ability. Its question, private grading key and recorded answer must test the same ability. The learner can inspect their own work and the help they received.
- Make due practice easy to find. Let the learner choose review or resume. Do not show the old lesson before retrieval. Naming a room can still cue the method.
- Preserve work through interruptions and the [guest limit](src/config/guest-turns.ts). A request to start a check is not an answer.

## Capabilities and Constraints
Stage 1 is one learner and one conversation. Test explanation and defense here. Defer audience practice (Stage 2) and debate (Stage 3) until independent performance holds up with outside learners.

## Brand Commitments
Think deeply. Speak clearly. Seek truth. Use calm, direct language. No model provider names in learner-facing copy. No streaks, badges or points. Send a reminder only when the learner asks for one, about an idea they kept. It never shows the idea or an answer.

## Evidence on Hand
Tests can show what the software did. Simulations can suggest what to investigate. Neither establishes what real learners remember. No demonstrated Socratink learning benefit yet. Do not invent usage, learner quotes, partnerships or results.

## Product Principles
- **The professor test:** Could the learner show a professor what they attempted,
  what the tutor supplied, what they changed and what they later did unaided?
  Make gaps in that record clear. This is a test of transparency, not a claim
  of institutional approval or permission to use AI on an assignment.
- Remove effort spent operating the app. Keep the effort of choosing, reasoning and explaining.
- Only the learner's answers can advance progress. Mark help. Never treat assisted success as independent evidence.
- Code owns structure across turns. The tutor model owns the turn. Code never judges whether a message is a real attempt: a model reads meaning and code checks its output. A separate model call grades answers; code validates the record and applies progress rules. See the [eight tutor rules](PEDAGOGY.md).

## Accessibility & Inclusion
Phone first. Use 44px targets, readable large text, reduced motion and both themes. Use the [design north star](DESIGN.md) to shape the learner’s experience and the [design system](DESIGN-SYSTEM.md) to implement it with Kinetik UI in plain CSS.
