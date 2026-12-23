# Is the first question about an added document a good one?

Date: 2026-12-23 | Owner: thread "Research how founders harden first encounters" | Status: baseline recorded

## Question
When a learner adds a document on Home and takes one of the goals Socratink wrote, does the tutor's first question make them think about the document's main idea?

## Change
None to the tutor or the app. This is a baseline. The eval can now send a document with a message, and has 20 new cases: 10 real documents, goals 1 and 2 of each.

## Base and candidate
- Base: branch `claude/project-thread-q76f8t`, whose tutor is main's (7f4ec7e).
- Candidate: none.
- Commit at pre-registration: this commit.

## Base score now
Not known. No eval case has included a document before. This run measures it.

## Scenarios and runs
- Target scenario: the 20 `first-question-*` cases.
- Guard scenarios: none, because nothing the learner gets has changed.
- Runs a side: 1. The aim is 20 different questions for one person to read, not a pass rate for each case.

## Measures
- Check result: the checks every reply gets (turn completed, no leaks, no double question).
- Second measure: Jon reads each goal with its first question and answers yes or no: "Would this question make a student think about the main idea of this document?"
- If they disagree: Jon's mark decides on question quality. A failed turn or a leak is a fault whatever the mark.

## Keep rule
There is no change to keep. The marks decide the next step:
- 18 or more of 20 yes: leave the first question alone.
- 14 to 17 yes: read the no answers for one shared cause, and fix that cause only if there is one.
- 13 or fewer yes: propose writing the first question in its own step, tested against this baseline in a paired run.
- A goal that promises more than the document teaches is counted apart from the question marks.

One run of each case cannot show how steady the tutor is on the same document. All ten documents are papers, chapters or lectures, so this says nothing about a student's own notes, slides or a course outline.

## Spend cap
- Provider and model: claude-sonnet-5-5 at low effort, the production tutor, for the goals and the questions.
- Expected cost: 30 calls (10 goal lists, 20 first questions), each carrying up to 60,000 characters of document. About $2 (estimate).
- Hard stop at: one dispatch. A run that fails for an infrastructure reason may be retried once.

## Result
- Workflow run ids: 51241430397 (claude-sonnet-5-5, 1 run of each case, branch at fba287a).
- Prompt hash: not read from the results file. The branch does not touch the tutor's prompt.
- Automatic checks: 20 of 20 cases clean (turn completed, one question, ends on a question, no internal notes).
- Change from the plan: Jon asked for Fable to mark in his place (2026-12-23), so these are a model's marks, not a person's. Fable was given the rule and the documents, and was not told the cut-offs or anyone else's view. It saw the questions before the documents, and read one document almost whole and the relevant parts of the other nine.
- Marks: 17 yes, 3 no. All 3 no marks and 3 of the yes marks are low confidence.
- The no marks: `ai-tutoring-trial-2` (a side finding of the trial), `fisher-matrix-2` (what a 68% interval means) and `right-hand-rule-history-2` (which way electrons drift).
- Goals: 0 of 20 promise more than the document teaches. Fable flagged `ai-judges-chapter-1`, but the chapter says "An entirely autonomous AI judge would violate core safeguards of Article 6(1)", so that goal holds.
- Transcripts read: all 20, by the thread and by Fable.
- Decision and one-line reason: NO CHANGE. 17 falls in the 14 to 17 band. The no marks share a cause, but it is not a fault in how the first question is written: all three are on goal 2, a narrower goal, and the tutor opened on groundwork for the goal the student picked. The rule asks about the document, so it marks that down.
- Seen on the way, not acted on: three openings lean on having read the document (`hopfield-chapter-2`, `radio-universe-lecture-2`, `what-is-work-for-2`), which a student who has just added it may not have done. The marking rule does not count this, and three single runs do not show how often it happens.
