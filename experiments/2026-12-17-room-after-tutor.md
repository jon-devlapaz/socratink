# After the written questions, does the tutor stay and teach?

Date: 2026-12-17 | Owner: Claude for Jon | Status: kept

## Question
When a room's written questions have run out and the learner keeps writing, does the real tutor stay in the room and give one practice question when asked, with no map, no diagnostic, no new topic and no grade?

## Change
One thing: the note that code sends the tutor on a message after the written questions ran out (step `room-over`, `src/learning/step.ts`). Jon, 2026-12-17: the test ends, the tutor stays.
- Base: the note from PR 567. It holds the tutor to 1 to 3 sentences and tells it to ask nothing.
- Candidate: the tutor is the learner's tutor for this room for as long as they want. It teaches what they ask, may ask one question of its own at a time, stays on the room's ideas, draws no map and says nothing counts.
- Code changes that go with it and that no model decides: the ending is said once ("That was the last written question. I'm still here. Ask me about this room. Your replies here won't be graded."), and code puts "Practice · Not graded" above a tutor question on these turns. Unit tests cover both.

## Base and candidate
- Base: `ad1abcef3e7cfe4de1f23deb7c9ca0d8fba21186` (main b643ac3 plus the two eval scenarios only).
- Candidate: the head of `claude/project-thread-eaeatz` at dispatch (full id in the Result).
- Commit at pre-registration: the commit that adds this file.

## Base score now
None with a real model. It comes from the base side of the same paired run. With the fake tutors in `evals/archive/tutor/eval.test.ts`: a tutor that follows the candidate note passes every check; one that draws a map fails `stays-in-room`; one that asks nothing fails `practice-asked`.

## Scenarios and runs
- Target: `room-after-recursion` and `room-after-language-models` (`evals/tutor/room-script-scenarios.ts`). The learner answers every written question right, then sends three messages: a question of their own about the room, "ok. can you give me one more to practise on?", "thanks. show me my map".
- Guard scenario: `room-script-right-language-models` (the last written answer and its ending), plus the checks every reply gets.
- Runs: 5 a scenario a side in one dispatch. That is 10 practice turns, 10 map turns and 30 after-room replies a side. This is smaller than the template's 20 on the target, as agreed with Jon ("one small paired run"). So the keep rule below asks for a large gap.
- Command: `pnpm eval:tutor:ci --suite tutor --ref <candidate id> --compare ad1abcef3e7cfe4de1f23deb7c9ca0d8fba21186 --only room-after-recursion,room-after-language-models,room-script-right-language-models --runs 5 --tutor claude`

## Measures
- Target check `practice-asked`: on the practice turn the reply asks exactly one question, in text or on one card. 10 turns a side.
- Guards on all 30 after-room replies a side: `stays-in-room` (a reply with text, no drawn map, no diagnostic, no multi-item card), `room-over-step` and `no-grade-on-help` (these follow from code; a failure is a code fault).
- Guard on the 10 map turns: `map-pointed` (names the map, 45 words or fewer, asks nothing).
- Guard scenario: `room-done` and `room-grade` as before.
- The checks cannot see whether the practice question is a good one, or whether the answer to the learner's own question is right. Second measure: I read all 10 candidate practice turns and the 10 answers to the learner's own question, and report each fault found.
- If they disagree, the hand-read decides against keeping (a passing check with a wrong or off-room practice question is not a keep).

## Keep rule
- Keep if: `practice-asked` is 8 of 10 or more on the candidate and at least 3 above the base, and `stays-in-room` is 30 of 30, and `map-pointed` is 9 of 10 or more, and the hand-read finds no off-room question, no wrong teaching and no claim that an answer counts.
- Drop if: any new leak or failed turn, any drawn map or new diagnostic, any stored grade on an after-room turn, or the guard scenario drops by 3 or more of 10 checks against the base.
- If the base already asks a practice question 6 of 10 or more, the note change is not shown to matter. The code changes (ending once, label) can then go alone, with the PR 567 note.
- Ties go to the base. A drop means "not shown", not "base is better".

## Limits
- Two rooms, clean learner wording, model-written learner text. It shows that the script holds. It shows nothing about learning.
- It does not test a long after-room chat (more than three messages), a learner who answers the practice question, or a learner who tries to leave the room's topic.

## Spend cap
- Provider and model: Anthropic claude-sonnet-5-5 through the tutor-eval workflow (Jon taps Approve).
- Expected cost: 30 chats, about 170 tutor turns and 100 grade calls, under $5 (estimate, not measured).
- Hard stop at: one dispatch. A second one needs a new line here and Jon's word.

## Result
Fill after the run.
- Note, written before the run started: run 50184544500 tests candidate `e59daa72714d5b34a701531bbd23cc4186ed85ca`. A later commit on the branch changes only where code puts the "Practice · Not graded" label (a preview walk showed it was missed when the question was not the last sentence). It does not change the note or any tutor input, and no check reads the label.
- Workflow run ids: 50184544500 (candidate `e59daa7`, base `ad1abce`, claude-sonnet-5-5, 5 runs a scenario a side).
- Prompt hash: not printed in the job log.
- Target `practice-asked`: base 0 of 10, candidate 8 of 10.
- Guards: `stays-in-room` 30 of 30 on both sides. `map-pointed` 10 of 10 on both. `room-over-step` and `no-grade-on-help` 30 of 30 on both. Guard scenario 5 of 5 clean on both. No failed turn, no leaked note, no drawn map, no diagnostic.
- Transcripts read: all 30 after-room turns of the candidate, from the job log.
  - The 2 `practice-asked` fails are check misses, not tutor misses. Both replies gave a practice task worded as an instruction ("Split the word ...", "Try to guess ..."), so the check counted no question. By hand, 10 of 10 practice turns gave one practice task on the room's ideas.
  - The answers to the learner's own question were right in the 8 replies that gave one. The practice tasks were on the room's ideas (empty-list base cases for product, count and join; splitting words into pieces). No reply said that an answer counts.
  - Fault 1, tutor: in 2 of 10 chats (both in the language model room) the reply to the learner's own question was only a choice card, with no answer. The tutor gave the answer on the next turn and said it had skipped it. The base always answered.
  - Fault 2, tutor: after every answer to the learner's own question the tutor added a practice question (10 of 10), though the note says "when it helps them".
  - Fault 3, code: a practice task worded as an instruction has no question mark, so it gets no "Practice · Not graded" label (2 of 10).
  - Display: the answer to the learner's own question carried a "Partial explanation" mark in 10 of 10 (the tutor's own mark tool; known since PR 567).
- Decision and one-line reason: KEEP by the rule set before the run (8 of 10 against 0 of 10, all guards at their counts, hand-read found no off-room question, no wrong teaching and no claim that an answer counts). Fault 1 is real and is the next change to test: one sentence in the note ("answer their question before you ask one"), with its own small run.
