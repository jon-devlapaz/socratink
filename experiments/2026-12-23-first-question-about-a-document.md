# Is the first question about an added document a good one?

Date: 2026-12-23 | Owner: thread "Research how founders harden first encounters" | Status: planned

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
Fill after the run.
