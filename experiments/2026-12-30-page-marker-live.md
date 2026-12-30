# The winning marker in the app, and a tutor that puts a slip right

Date: 2026-12-30 | Owner: Jon | Status: planned

## Question
Does the marker that won `2026-12-30-three-markers.md` do as well inside the app, now that answers put as a question reach it too? And does the tutor put a slip right when the mark is "right"?

## Change
In rooms from the learner's own page only. Library rooms keep their marker and their note.
1. The marker: today's Sonnet 5.5 with the written rule and the reply shape. The prompt is byte for byte the one tested. The slip it names is thrown away.
2. A message that ends on a question mark goes to the marker, unless code can tell it is the learner's own question. Before, a right answer put partly as a question was never marked. Now a side question such as "Can I see my page?" depends on the marker skipping it.
3. The tutor's note. Before: "A full answer: <the page line>". Now: "The line of their page behind it, which may say more or less than a good answer needs: <the page line>". And after "Their answer is marked: right." it now says: "That covers what the question asks. If something else in it is a mistake, put that right in one line."

A good reply to "...a higher number of antibodies gives the virus an advantage in hiding. I think the virus had 39 genes": says what is right, and that it has 29 genes, not 39. A bad one: passes over the 39, or tells the learner the answer was not enough.

## Material
Code: `evals/tutor/page-marker.ts`, messages: `page-marker.json`.
- Marks: the 103 messages of the last test with the true marks two blind readers settled, and the case this began with. New: 12 side questions put as questions, and 12 answers put as questions (4 right, 4 half right, 4 wrong). Claude wrote these 24. gpt-6.3-astra marks them blind before the run, and a message on which it disagrees is changed or left out before the run. Code holds back 3 of the side questions itself, so 9 reach the marker, with the 10 messages of the last test that are no try. Three runs.
- Replies: 20 answers, each with its page, on the app's own prompt and note and Opus 5.6: the 8 right answers with a slip, 8 right ones with none, 4 half right ones. Old note and new note, twice each: 80 replies. The mark is given, not made. The chat before the answer teaches nothing, so a correction is the tutor's own reading.
- A reader that is not Claude (gpt-6.3-astra) reads the 80 replies in a mixed order, without knowing the note, with the document at hand.

Help given before the answer does not change what the marker reads: it gets the written question alone, and code counts the help.

## Decision rule
In code: `decideMarks` and `decideReplies`.

Marks, first run:
- at most 7 right answers marked down (5 in the test) and at most 5 passed that are not right (3 in the test);
- at most 1 of the 19 messages that are no try gets a mark, and at most 1 try gets none;
- of the answers put as a question, at most 1 right one marked down and at most 1 other passed;
- the case this began with is right in all 3 runs.

Replies:
- the new note puts the slip right in at least 12 of 16;
- it invents at most 1 mistake more than the old note does over 40 replies;
- it contradicts the mark no more often than the old note does.

If the marks fail only on messages that are no try, or only on answers put as a question, change 2 goes and the rest can stay. If the replies fail, the right-answer sentence of change 3 goes, and the tutor is as it was on slips. If the marks fail otherwise, nothing goes live.

## Limits
AIs wrote the messages and set the marks. The rule was chosen on 100 of these messages, so they show that the app does what the test did, and not how it does on new ones. Only the 24 new ones are unseen by the rule. Eight slips are few. Nothing here is about learning.

## Spend cap
About 380 marks on Sonnet 5.5 and 80 replies on Opus 5.6 with a whole document each, through `pnpm eval:tutor:ci`. Expected $6 to $8. Hard stop at $12.

## Result
Fill after the run.
