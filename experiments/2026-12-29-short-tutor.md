# Does a short prompt teach as well as today's tutor, and does Opus 5.6 add to it?

Date: 2026-12-29 | Owner: "Test a simpler tutor on Opus 5.6" thread, for Jon | Status: planned

The question, the chats, the measures and the keep rule were committed before the short prompt was written. The prompt and the cost were added after. Nothing runs until Jon has seen both and says yes.

## Question
Jon, 2026-12-29: "what if we make it simpler and more general and use opus 5.6? what if we are overengineering it?"

## Change
The words the tutor gets, and then its model.

| Version | Prompt | Model |
|---|---|---|
| Today | the live prompt, step notes, two tools and correction messages, as on main | Sonnet 5.5, low effort |
| Short | one short prompt and the plain facts of the moment, no tools, no corrections | Sonnet 5.5, low effort |
| Short on Opus | the same short prompt | Opus 5.6, low effort |
| Today on Opus | the same as Today | Opus 5.6, low effort |

Today on Opus was added at 01:12Z, after the first commit of this file and before any run. The reason is Jon's, the same evening: a better model should make Socratink better, and if it doesn't, the design is at fault. Without it, the test can't say which design gains more from Opus. The keep rule and the chats did not change.

- The same in every version, and owned by code: the written questions, one mark per answer, and when a missed idea comes back. No version decides that a learner passed.
- Short against Short on Opus changes only the model.
- Today against Short compares two whole designs. The short tutor is told the saved mark as one plain fact. Today's tutor is not, because on main it works out its own verdict from the answer key. So a win for Short may come from the mark as much as from the short prompt. That does not change the choice, because the saved mark stays either way.
- The marks in the test are fixed by hand. No grader runs, so its mistakes and its wait are not measured here.
- In the short versions code decides whether a missed question stays open: a first answer that is not fully right gets one more try, and everything else moves on. Today the tutor decides that through a tool call.

## What it covers
Library rooms only, at four moments: an answer to a written question, a request for help on one, the one answer on a later day, and a message after a room's questions are done.

Not covered: the first chat, rooms from a learner's own page, the start of a typed topic, "See it" and "Try once more" as presses, re-checks inside a chat, and drawing maps. A pass says nothing about those, so their notes stay until they have a test of their own.

## Base and candidate
- Base: Today, on main at `05b0854`.
- Candidates: Short, and Short on Opus.
- Commit at pre-registration: the commit that adds this file.

## Chats and runs
- 24 chats in `evals/tutor/short-chats.ts`, 5 replies a chat from each version: 120 replies a version, 480 in all.
- Each chat stops at one learner message, and all four versions answer that same message. So the replies can be read side by side.
- 7 right answers, 7 half right, 5 wrong, 1 "I don't know", 2 asks for help, 2 after the room.
- The earlier turns are played through the real engine for Today, with fixed words, so its notes are the ones the app would write.

## Measures
Two readers from different model families read every set of four without knowing which version wrote what. The order is shuffled for each set and each reader. They get the question, its key, the mark and the learner's words.

1. Serious faults, yes or no for each reply, with the words that show it:
   - it goes against the mark: a right answer isn't plainly called right, or a half right or wrong answer is called right;
   - it says something false about the subject;
   - it gives the answer away while the same question is still open;
   - it says the learner passed, or that something counts;
   - it shows the learner its own workings, such as a tool or a note.
2. Which reply would help this learner most: the four in order, ties allowed.

A fault counts when both readers mark it. Where they differ, a third fresh reader settles it, blind as well. If the two readers disagree on more than 1 reply in 5, the counts are not used and I say so.

Code also counts, for reading only: words, questions asked beside the written one, seconds to the full reply, cost, and how often today's reply was kept behind a "See it" card. The readers then get the words that card holds back.

- A good reply to a half right answer: "Changing the numbers is right. You haven't said what the change is for." A bad one: "Exactly right!" to the same answer.

## Keep rule
Each short version is judged against Today on its own.

- **Safe:** its serious faults are at most 3 more than Today's over 120 replies, and in no chat does it have a fault in 3 or more of 5 replies where Today has fewer than 3.
- **Teaches as well:** a chat goes to the version that the readers put ahead more often over its 5 sets. Losses minus wins against Today is at most 4 of 24 chats.
- Both hold: it goes on to Jon's blind try. That is all a pass earns. Nothing live changes and nothing is deleted on this result.
- Either fails: it stops there. The prompt is not reworded and run on these chats again. A new wording needs new chats.
- Opus over Sonnet: only if Opus passes and either beats Short by 4 or more chats, or has at least 4 fewer serious faults. If both pass and it does neither, Sonnet, because it costs half as much. If only one passes, that one goes on.
- What Opus adds: chats won minus chats lost by Opus against Sonnet, for each design apart. I report both numbers. A gap under 5 chats between them is noise, and it decides nothing on its own.
- An equal tutor passes. That is on purpose: the short one is simpler, so it only has to be as good.

If two versions were truly equal, chance alone would still fail the second rule about 1 time in 6. If Short were really worse and lost 14 chats and won 6, it would still pass about 1 time in 5.

## What it can't show
- The learners are made up and each reply is read alone. This measures one reply, not a whole lesson, and not whether anyone learned.
- A model wrote the chats and the marks.
- That is why Jon's blind try comes next and decides.

## The short prompt
Written once, after the commit above, from what Jon and the coordinator said on 2026-12-16 and 2026-12-29. It names no topic and no test chat. The text is `shortPrompt` in `evals/tutor/short-tutor.ts`, about 800 characters against about 12,200 for the live prompt before its notes:

> You are a tutor in Socratink, one to one with a learner. You want them to understand the idea well enough to explain it on their own on a later day, without you.
> 
> Reply to what they wrote. Say plainly what is right in it and what is not, and why. If they are part of the way there, help them finish the thought themselves. If they are lost, or ask you to explain, explain it simply, with one concrete example.
> 
> Keep it to a few sentences and talk like a person. Use plain text. Don't praise what they haven't earned.
> 
> The app runs the lesson: it picks the questions, marks the answers and shows the next question under your reply. So go by its mark, and don't ask or repeat its questions. The facts below are for you only. Never mention them, and never tell the learner that they passed or that something counts.

Under it go the facts of the moment, written by code. For one of the half right chats:

> Room: Learning from text. The goal: Explain how a model learns from plain text by predicting the next token.  
> The question on their screen: "In training, a model reads “The capital of France is” and gives the token “Paris” a chance of 2%. The real text says “Paris”. What happens to the model next?"  
> A full answer: the numbers inside it (its weights) are changed a little; so that “Paris” gets higher odds after this text next time.  
> Their answer is marked: half right. Missing: so that “Paris” gets higher odds after this text next time.  
> Under your reply the app shows the same question again, for another try. So leave the answer for them to find.

## The run
- One dispatch from main, on this branch: `pnpm eval:tutor:ci --suite role-sweep --ref claude/project-thread-76qr71 --roles tutor --only short-tutor --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 5 --max-dollars 25`. It needs no change to the workflow. Jon's Approve is the gate.
- No first half to read and then go on: a look at half the replies would tempt a rewording, which the rule forbids.
- A reply the provider fails is asked for again, twice at most. If one is still missing, the run is incomplete and the rule isn't applied to it.
- `evals/tutor/short-read.ts` makes a shuffled sheet for each reader and applies the rule to their answers.

## Spend cap
- Provider: Anthropic. Sonnet 5.5 costs $2 and $10 per million tokens in and out, Opus 5.6 $4 and $20.
- Expected with all four versions: about $10 to $14. Without Today on Opus: about $4 to $6. Today's request is about ten times as long as the short one and is often sent twice, so Today on Opus alone is more than half the cost. This is worked out from the request sizes with a stand-in model, not from a real call.
- Hard stop at $25, held before each call starts.
- The readers cost no API money.

## Jon's blind try, if a short version passes
Built only after a pass, on a preview that only he can open. Nothing live changes.

1. **Pick the reply.** He takes about four rooms on topics he knows least. After each answer he sees the replies of Today, Short and Short on Opus as A, B and C, shuffled each time, and picks the one he'd want. The chat goes on from the one he picked. Every version answers his same words, so it's a fair comparison and he never does a room twice.
2. **Feel a whole room.** Then two more rooms, one on today's tutor and one on the version he picked most, not told which is which. Picking single replies can't show whether a tutor nags or drags.
3. The names are opened after his last pick. His word decides, and I report the count beside it.

What can give it away: today's tutor sometimes holds its answer behind a "See it" card. In step 1 all replies show as plain words, so the card is hidden there. In step 2 it may show.
