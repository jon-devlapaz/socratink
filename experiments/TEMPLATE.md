# <short name>

Copy this file to `experiments/YYYY-MM-DD-<slug>.md`. Fill every line above "Result", then commit it before the first paid run. That commit is the pre-registration: do not change the keep rule after the run starts.

Date: | Owner: | Status: planned / running / kept / dropped

## Question
One sentence.

## Change
One thing only. Branch, env var, or tutor.

## Base and candidate
- Base:
- Candidate:
- Commit at pre-registration:

## Base score now
The base's own score on the target, from a run on the same commit. Set the keep rule from it, not from an old run.

## Scenarios and runs
- Target scenario:
- Guard scenarios (the guard pack, `--only guards`, plus any others; always also: no new leaks, failed turns, or double questions):
- Runs a side: at least 10, and 20 on the target. The workflow allows 5 runs a scenario per dispatch.

## Measures
- Check result:
- Second measure, if the check can miss the behaviour (for example a blind hand-read):
- Which measure decides if they disagree:

## Keep rule
- Keep if:
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".

## Spend cap
- Provider and model:
- Expected cost:
- Hard stop at:

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:

Then add one row to `experiments/LOG.md`. A scenario that held 10 of 10 on base graduates into the guard pack: add `guard: true` to it in `evals/tutor/scenarios.ts`. A settled teaching rule also goes to PEDAGOGY.md.

This file is the record, not the branch. When the experiment is dropped, delete its branch the same day. When it is kept, its PR merges and the branch goes with it.
