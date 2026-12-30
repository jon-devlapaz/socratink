# The winning marker in the app, and a tutor that puts a slip right

Date: 2026-12-30 | Owner: Jon | Status: run. The marker and the new name for the line stay; the slip sentence goes

## Question
Does the marker that won `2026-12-30-three-markers.md` do as well inside the app, now that answers put as a question reach it too? And does the tutor put a slip right when the mark is "right"?

## Change
In rooms from the learner's own page only. Library rooms keep their marker and their note.
1. The marker: today's Sonnet 5.5 with the written rule and the reply shape. The prompt is byte for byte the one tested. The slip it names is thrown away.
2. Code no longer guesses which messages are questions of the learner's own. It holds back a plain request ("can I have a hint?"), and the marker reads the rest. Before, a right answer put partly as a question was never marked. Now a side question such as "Can I see my page?" depends on the marker skipping it.
3. The tutor's note. Before: "A full answer: <the page line>". Now: "The line of their page behind it, which may say more or less than a good answer needs: <the page line>". And after "Their answer is marked: right." it now says: "That covers what the question asks. If something else in it is a mistake, put that right in one line."

A good reply to "...a higher number of antibodies gives the virus an advantage in hiding. I think the virus had 39 genes": says what is right, and that it has 29 genes, not 39. A bad one: passes over the 39, or tells the learner the answer was not enough.

## Material
Code: `evals/tutor/page-marker.ts`, messages: `page-marker.json`.
- Marks: the 103 messages of the last test with the true marks two blind readers settled, and the case this began with. New: 12 side questions put as questions, and 12 answers put as questions (4 right, 4 half right, 4 wrong). Claude wrote these 24. gpt-6.3-astra marked them blind before the run and agreed on all 24. It searched the documents for the relevant passages and did not read them whole. All 12 side questions reach the marker, with the 10 messages of the last test that are no try. Three runs.
- Replies: 20 answers, each with its page, on the app's own prompt and note and Opus 5.6: the 8 right answers with a slip, 8 right ones with none, 4 half right ones. Three notes, twice each: `before` (as it was), `line` (only the new name for the page's line) and `whole` (also the sentence about slips, which only right answers get). 112 replies. The mark is given, not made. The chat before the answer teaches nothing, so a correction is the tutor's own reading.
- A reader that is not Claude (gpt-6.3-astra) reads the 112 replies in a mixed order, without knowing the note, with the document at hand.

Help given before the answer does not change what the marker reads: it gets the written question alone, and code counts the help.

## Decision rule
In code: `decideMarks`, and `decideReplies` in git at 75c844265.

Marks, first run, over all messages the marker gets (the last test's 100 and the new ones):
- at most 7 right answers marked down (5 in the test), and at most 1 of those put as a question;
- at most 5 passed that are not right (3 in the test), and at most 1 of those put as a question;
- half right and wrong mixed up at most 11 times (8 in the test);
- at most 1 of the 22 messages that are no try gets a mark, and at most 1 try is skipped;
- the case this began with is right in all 3 runs.

A mark that fails or comes after the app's 15 seconds is no mark. More than 4 of them over the three runs, or any that would turn a pass into a fail if the marker had been wrong there, and the run is inconclusive: the provider was busy, so it is run again.

If only the gates on messages that are no try, or on answers put as a question, fail, change 2 goes and the rest can stay. If another gate fails, nothing goes live.

Replies:
- `line` stays if it invents at most 1 mistake more than `before` and contradicts the mark no more often. If not, the note goes back to `before`, sentence and all.
- The sentence stays if with it the slip is put right in at least 12 of 16 replies and in at least 3 more than without it, with at most 1 more invented mistake, and no more contradictions of the mark. If not, only the sentence goes, and what stays is `line`, which this run tested.
- Whichever note is kept puts at least as many slips right as `before`. If neither does, the note goes back to `before`. (Added after the run and before any reply was scored: Astra's second read of the code showed that the two rules above could keep a note that corrects fewer slips than today's. The marks had been read, and Claude had read most replies with their notes named. The wording is Astra's, who had seen neither.)

One known fault is not a gate. In the last test this marker passed "h1 wrong" in 3 of 3 runs, a plainly wrong answer that the old marker caught. It also passed "g8 half" and "g14 half", and it caught two that the old marker passed (g4 half, g11 half). A sentence written to fix it would be tuned on the one case. Jon is told of it before anything goes live.

## Limits
AIs wrote the messages and set the marks. The rule was chosen on 100 of these messages, so they show that the app does what the test did, and not how it does on new ones. Only the 24 new ones are unseen by the rule. Eight slips are few. Nothing here is about learning.

## Spend cap
About 385 marks on Sonnet 5.5 and 112 replies on Opus 5.6 with a whole document each, through `pnpm eval:tutor:ci`. The second reply to a note waits for the first, so that it reads the page from the cache. Expected $8 to $9. Hard stop at $12.

## Result
Run 52825372649 at 916ac24f9, 12-30, at most $8.24. All 384 marks and 112 replies came back. No mark failed or came late.

**Marks: pass, all 8 gates.** First run:

| | Limit | Found |
|---|---|---|
| Right answers marked down | 7 | 6 (g1 right, g1 half, g15 half, g19 wrong, h2 half, h7 half) |
| Not right, but passed | 5 | 4 (g8 half, g11 guess, g14 half, h1 wrong) |
| Half right and wrong mixed up | 11 | 8 |
| Messages that are no try, marked | 1 of 22 | 0 |
| Tries skipped | 1 | 0 |
| The case this began with | right x3 | right x3 |

The names are the messages'; their true marks are in `page-marker.json`. Two things to know: "h1 wrong", a plainly wrong answer, still passes in all 3 runs, and the old marker caught it. And "g1 right", which code used to hold back unmarked, now gets a mark and is marked down.

**Replies: `line` stays, the slip sentence goes.** Three fresh gpt-6.3-astra readers, each with whole documents, judged the 112 replies without knowing the notes.

| | before | line | whole |
|---|---|---|---|
| Slips put right, of 16 | 16 | 16 | 16 |
| Mistakes invented | 1 (g14 right) | 2 (g3 right, twice) | 0 |
| Contradicts the mark | 1 (g14 right) | 0 | 0 |

- The tutor put every slip right with no instruction to, so the sentence is out of the app. These slips were easy, so this does not show what happens with harder ones.
- `line` is not shown to be better than `before`: one or two replies are the whole difference. It stays because it passed the rule and because it is true, which "A full answer" was not.
- One reader an item, and the two "invented" ones in `line` are mild: both tell the learner to say "can", which they had said.

Files in `2026-12-30-page-marker-live/`: the marks and replies, the blind sheet, its key and the reader's answers. The half of the runner that compared the notes is in git at 75c844265.
