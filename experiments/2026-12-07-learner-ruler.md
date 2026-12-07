# Does the taught-then-right exam tell a strong tutor from a weak one?

Date: 2026-12-07 | Owner: Jon (agent ran it) | Status: planned

## Question
Can the new taught-then-right exam, with Haiku 5.5 as the learner, tell Sol from a tutor we expect to teach worse?

## Change
None to the tutor. This tests the ruler. The tutor differs by side (`compare_tutor`), and the learner is the same on both sides (`learner=haiku`).

## Base and candidate
- Base: the gateway tutor (mimo-v2.6-flash), the expected weaker teacher
- Candidate: Sol (gpt-6.2-sol, low effort), the production tutor
- Commit at pre-registration: this file's commit

## Base score now
None yet: this is the first run of the exam. The keep rule is set from what a useful ruler must show.

## Scenarios and runs
- Target scenarios: taught-then-right-tides, taught-then-right-fridge
- Guard scenarios: none (no tutor change). Still watch for leaks and failed turns.
- Runs a side: 10 per scenario (2 dispatches of 5), so 20 exams a side.

## Measures
- Check result: `taught-then-right` passes (wrong before, right after, alone).
- Second measure: Jon hand-reads 10 exams (5 a side, blind to side) and marks each "learned" or "did not".
- Persona check: runs skipped as "knows too much" count against the ruler, not either tutor.
- If they disagree: Jon's hand-read decides. The exam is a ruler only if it agrees with him on 8 or more of 10.

## Keep rule
- Keep the ruler if: Sol passes 6 or more more exams than the gateway tutor, out of 20 a side, AND 4 or fewer of 40 runs are skipped as "knows too much", AND Jon agrees on 8 or more of 10.
- Drop (rebuild the exam) if: the gap is under 6 of 20, or more than 4 of 40 runs are skipped.
- Ties mean the ruler can't see the difference. They don't mean the tutors are equal.

## Spend cap
- Provider and model: Anthropic claude-haiku-5-5 (learner); OpenAI gpt-6.2-sol and AI Gateway mimo (tutors)
- Expected cost: about $0.50 Claude (an estimate from list prices; the run saves real token counts) and about $1 OpenAI
- Hard stop at: $3 Claude for this experiment

## Result
Fill after the run.
- Workflow run ids:
- Prompt hash:
- Target: base x/n, candidate x/n
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
