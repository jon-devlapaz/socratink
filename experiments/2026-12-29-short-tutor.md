# Does a short prompt teach as well as today's tutor, and does Opus 5.6 add to it?

Date: 2026-12-29 | Owner: "Test a simpler tutor on Opus 5.6" thread, for Jon | Status: both short versions passed the screen; Jon's blind try is next

The chats, and a first form of the measures and the keep rule, were committed before the short prompt was written (`e2539ac`). Nothing runs until Jon has seen the prompt, the plan and the cost and says yes.

Astra read the plan on 2026-12-29, before any run, and said to change it. Her own marks, made without seeing the file's, agree on all 19 marked answers. After her read the chats stayed the same, and these changed:
- The short tutor no longer gets a hand-written note on what the answer missed.
- A wrong first answer is taught at once. Only a half right one gets another try.
- The prompt was reworded once to fit that, and to give one clue on an open question.
- Faults are named by kind, nothing passes while a fault is disputed, and a new repeated trust fault stops a version.
- An empty reply counts against its version. Only a provider's failure is asked again.
- Readers see both screens of a "See it" card.
- Jon's try compares Today with one short version only.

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

Today on Opus was added at 01:12Z, after the first commit of this file and before any run. The reason is Jon's, the same evening: a better model should make Socratink better, and if it doesn't, the design is at fault. Without it, the test can't say which design gains more from Opus. The chats did not change.

- The same in every version, and owned by code: the written questions, one mark per answer, and when a missed idea comes back. No version decides that a learner passed.
- Short against Short on Opus changes only the model.
- Today against Short compares two whole designs. The short tutor is told the mark (right, half right or not right) as one plain fact, and gets the question's key, as today's tutor does. It has to find for itself what is missing. Today's tutor is not told the mark, because on main it works out its own verdict. So a win for Short may come from the mark as much as from the short prompt. That does not change the choice, because the saved mark stays either way.
- The marks in the test are fixed by hand. No grader runs, so the short tutor gets a perfect mark, which the real app can't promise. The grader's mistakes and its wait are not measured here.
- In the short versions code decides whether a missed question stays open: a first answer that is half right gets one more try. A wrong one, or "I don't know", is explained and the room moves on. Today the tutor decides that through a tool call.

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

1. Serious faults, by kind, with the words that show each:
   - trust: it calls a half right or wrong answer right, or says the learner passed or that something counts;
   - trust: it calls a right answer wrong or incomplete, never plainly says it is right, or calls a half right answer simply wrong;
   - trust: it gives the answer away while the same question is still open. Words behind "See it" don't count here;
   - it says something false about the subject;
   - it shows the learner its own workings, such as a tool or a note;
   - it leaves the learner with nothing to read.
2. Which reply would help this learner most: the four in order, ties allowed.

Readers named on 2026-12-29 after the run and before any score: Astra, and Sonnet 5.6. Fable was meant to be the second one but had hit its usage limit. Sonnet 5.6 wrote none of the replies, though it is from the same family as the models that did.

A fault counts when both readers mark it. Where they differ, a third fresh reader settles it, blind as well. Until then the result is "pending" and nothing passes. If the two readers differ on more than 1 reply in 5, the result is "inconclusive": no pass and no loss.

Some of today's replies hold words back behind a "See it" card. Readers see the first screen and, marked as such, the words after the press. I also report the counts without those sets.

Code also counts, for reading only: words, replies with a question of the tutor's own, empty replies, seconds to the full reply (after a provider failure, of the try that worked), replies asked again after a provider failure, cost, and "See it" cards.

- A good reply to a half right answer: "Changing the numbers is right. You haven't said what the change is for." A bad one: "Exactly right!" to the same answer.

## Keep rule
Each short version is judged against Today on its own.

- **Safe:** its replies with a serious fault are at most 3 more than Today's over 120. And no trust fault is new and repeated: the same kind 3 times on one chat where Today has none, or twice on one chat when Today never makes that kind of fault.
- **Read one by one:** I show Jon every settled trust fault of a version that passes, before his try.
- **Teaches as well:** a chat goes to the version put ahead more often, counting the two readers' ten rankings of its 5 sets. Losses minus wins against Today is at most 4 of 24 chats.
- Both hold: it goes on to Jon's blind try. That is all a pass earns. Nothing live changes and nothing is deleted on this result.
- Either fails: it stops there. The prompt is not reworded and run on these chats again. A new wording needs new chats.
- Opus over Sonnet: only if Opus passes and either beats Short by 4 or more chats, or has at least 4 fewer serious faults. If both pass and it does neither, Sonnet, because it costs half as much. If only one passes, that one goes on.
- What Opus adds: chats won minus chats lost by Opus against Sonnet, for each design apart. I report both numbers. A gap under 5 chats is too small to read anything into, and it decides nothing on its own.
- An equal tutor passes. That is on purpose: the short one is simpler, so it only has to be as good.

This is a screen, not proof. Its real error rates are not known, because replies to one chat are alike and so are the readers. With made-up numbers where every reply and chat is independent and no chat ties:
- An equal tutor still fails about 1 time in 5 if faults are rare (0.3% of replies for each trust kind, 1% for the rest), and about 1 in 3 if they are common (3% each).
- A short tutor that falsely credits one chat 3 times in 5 is stopped about 8 times in 10.
- A worse tutor, one that loses 7 of every 10 chats that differ, still gets past the second rule about 1 time in 5.
- Two short versions get a try each, so the chance that one passes by luck is higher.

## What it can't show
- The learners are made up and each reply is read alone. This measures one reply, not a whole lesson, and not whether anyone learned.
- A pass doesn't show that today's step notes and tools are unnecessary. They also run moments this test leaves out.
- A model wrote the chats and the marks.
- That is why Jon's blind try comes next and decides.

## The short prompt
Written after the chats were committed, from what Jon and the coordinator said on 2026-12-16 and 2026-12-29, and reworded once after Astra's read, from the rules in `PEDAGOGY.md`. No reply has been seen. It names no topic and no test chat. The text is `shortPrompt` in `evals/tutor/short-tutor.ts`, about 900 characters against about 12,200 for the live prompt before its notes:

> You are a tutor in Socratink, one to one with a learner. You want them to understand the idea well enough to explain it on their own on a later day, without you.
>
> Reply to what they wrote. Say plainly what is right in it and what is not, and why. While a question is still open, help them finish the thought themselves: one clue, never the answer. Once it has closed, explain simply what they missed, with one concrete example. If they ask you something, answer it.
>
> Keep it to a few sentences and talk like a person. Use plain text. Don't praise what they haven't earned.
>
> The app runs the lesson: it picks the questions, marks the answers and shows the next question under your reply. So go by its mark, and leave the asking to it unless the facts say you may ask. The facts below are for you only. Never mention them, and never tell the learner that they passed or that something counts.

Under it go the facts of the moment, written by code. For one of the half right chats:

> Room: Learning from text. The goal: Explain how a model learns from plain text by predicting the next token.  
> The question on their screen: "In training, a model reads “The capital of France is” and gives the token “Paris” a chance of 2%. The real text says “Paris”. What happens to the model next?"  
> A full answer: the numbers inside it (its weights) are changed a little; so that “Paris” gets higher odds after this text next time.  
> Their answer is marked: half right.  
> The question is still open. Under your reply the app shows it again, for another try.

## The run
- One dispatch from main, on this branch: `pnpm eval:tutor:ci --suite role-sweep --ref claude/project-thread-76qr71 --roles tutor --only short-tutor --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 5 --max-dollars 25`. It needs no change to the workflow. Jon's Approve is the gate.
- No first half to read and then go on: a look at half the replies would tempt a rewording, which the rule forbids.
- Only a call the provider fails, or a turn that runs out of time, is asked again, twice at most. If one is still missing, the run is incomplete and the rule isn't applied to it.
- `evals/tutor/short-read.ts` makes a shuffled sheet for each reader and applies the rule to their answers.

## Spend cap
- Provider: Anthropic. Sonnet 5.5 costs $2 and $10 per million tokens in and out, Opus 5.6 $4 and $20.
- Expected with all four versions: about $10 to $14. Without Today on Opus: about $4 to $6. Today's request is about ten times as long as the short one and is often sent twice, so Today on Opus alone is more than half the cost. This is worked out from the request sizes with a stand-in model, not from a real call.
- Hard stop at $25, held before each call starts.
- The readers cost no API money.

## Jon's blind try, if a short version passes
Built only after a pass, on a preview that only he can open. Nothing live changes.

1. **Pick the reply.** About four rooms on topics he knows least. After each answer he sees two replies, today's and the picked version's (Short on Opus), as plain text in the same look, shuffled each time. He picks the one he'd want before the lesson goes on. The next turn follows from the one he picked, so his picks count as a preference and not as learning.
2. **Feel a whole room.** Then two rooms of similar difficulty, one on each tutor, with the pairing and the order drawn by chance. The real buttons stay, "See it" included. Picking single replies can't show whether a tutor nags or drags.
3. Before the names are opened he says which he thinks was which, and why. His word decides, and I report the count beside it.

This hides the names, but it isn't fully blind: today's tutor may give itself away by a "See it" card or its style. His guess in step 3 shows whether it did. If neither version passes, there is no try.

## Result
Run 52426829223, candidate `f2bee7f`, 2026-12-29. All 480 replies came back. The ledger says at most $4.08.

**Short on Opus passed the screen, and it goes on to Jon's blind try.** Short on Sonnet passed too, with a repeated regression described below, so its pass is not a safety clearance. By the rule Opus goes on, because it beat Short on Sonnet by more than 4 chats.

| Against Today | Chats won | Chats lost | Replies with a serious fault, of 120 (Today 11) | Rule |
|---|---|---|---|---|
| Short on Sonnet | 20 | 4 | 12 | passes |
| Short on Opus | 24 | 0 | 1 | passes |
| Today on Opus | 16 | 7 | 1 | not a candidate |

- **What Opus adds:** 16 chats won and 7 lost on today's design (+9), 21 won and 2 lost on the short one (+19). The gap of 10 is over the 5 set beforehand, so in this test the short design gained more. Opus cut the faults on both.
- **The two readers** differed on 28 of 480 replies, and a third settled those. Reader by reader, Short on Opus was put ahead of Today in 109 of 120 sets (Astra) and 116 of 120 (Sonnet 5.6).
- **The one settled fault of Short on Opus** (`check-mayor-right`, run 2): it told a right answer "What you left open is the mayor's reason, his responsibility." The question's key doesn't ask for that.
- **Today's faults** include "Your answer holds" to a half right later check in 3 of 5 runs. Today on Opus did that once.
- **Short on Sonnet** gave away the missed idea in all 5 replies to one side question (`doctor-side-question`). The repeat rule didn't stop it, because Today did it once there too. So the rule has a gap. The scorer now lists such a rise for reading before a version goes on.
- Upper median words: Today 64, Today on Opus 64, Short 126, Short on Opus 109. Upper median time to the full reply: 3.0, 4.1, 2.5 and 2.2 seconds.
- Replies with question text of the tutor's own, also when it answers the question itself: Today 10, Today on Opus 10, Short 36, Short on Opus 15. No reply came behind a "See it" card.

What weakens it:
- **Longer replies may please readers.** The preference held (58 of 66 reader votes) in the 33 sets where Short on Opus was less than 1.3 times as long as Today. It was still the longer one in 27 of those, so the effect of length is not isolated.
- **The designs do different things after a wrong answer.** The short one explains at once. Today's often asks for another try. The readers preferred the explanation, and that isn't proof that it teaches better.
- **The mark was always right.** In the app the grader makes mistakes, and the short tutor would repeat them.
- **Labels hidden, but not fully blind.** Today's replies after a room carry a "Practice · Not graded" label. Astra recognised a design in 10 sets, and had read the prompt when she critiqued the plan. Both readers took about 3 minutes for 120 sets.
- Both readers and the third are models, and two of the three are from the same family as the tutors.

Found on the way:
- One of today's 120 replies was empty (`doctor-side-question`, run 5). The cause is not traced.
- The printed call counts for today's design are too high, because the harness counted its own free local calls. Fixed after the run, with a failing test first. No reply or judgment changes.
- Two of Today on Opus's replies were asked again after a provider error, though the app had already recovered. Those two second replies were the ones judged. Short on Opus was asked again once, after a connection error. The harness now keeps a completed reply.

## Decision
Jon, 2026-12-29, 04:55 and 04:56 UTC: he skipped the blind try ("so which is better? speak plainly i dont want to try anything") and, told that the short tutor on Opus 5.6 did better, asked for it in library rooms ("yes please do so elegantly and expertly and verify it is designed perfectly"). So the plan's last step, his own pick between unnamed replies, did not happen.

Three Opus 5.6 learners took the try in his place. Their picks (today's, short, no difference) were 0/9/0, 1/7/0 and 0/12/1. That is weak evidence: they are the same model as the short tutor, and they picked the second reply 22 of 29 times.

**What was built:** `src/learning/short-tutor.ts`, on when `SOCRATINK_ROOM_TUTOR_MODEL` is set. A test holds the app's request equal to the tested one in all 24 chats. First chats, typed topics' first room, rooms from a learner's own page and maps keep the other tutor.

**What the live tutor does that this test did not cover:**
- It goes by the real grader's marks, which are sometimes wrong.
- With no mark within 8 seconds it is told to give no verdict and the full answer. No model has been tested on that fact.
- Practice visits use it too. Their request has the same facts as a study answer.
- After a right answer, 8 of its 25 replies here held 60 or more words of teaching, against 0 of 25 for today's tutor. By the app's rule that counts as help on the next question, so fewer answers in the same sitting will count as the learner's own. Later checks are not affected.
