# Socratink

Make the smallest complete change. Follow `CONSTITUTION.md`.
Scope `PRODUCT.md`, outcomes `NORTH-STAR.md`, tutoring `PEDAGOGY.md`, UI `DESIGN.md`, review `REVIEW.md`.
Verify behavior in code and tests. Flag policy conflicts.
Done means `pnpm check:fast` and `pnpm smoke` pass; paste their output in your report. `pnpm check` runs serially.
For logic fixes, show a failing test first, because a fix with no failing test can pass without fixing anything. Do not weaken tests to get green.
Run paid evals only through the `tutor-eval` GitHub workflow, because Jon's Approve tap there is the spend gate. Before one, copy `experiments/TEMPLATE.md`, fill it and commit it.
Ask before adding dependencies, changing schemas, authentication or deployment, or deleting tests or data, because these are hard to undo.
When checks pass, commit to your branch, push and open a PR. Never push to `main`.
Jon has already approved these, so do them without asking: dispatch `tutor-eval` runs in an agreed plan, delete merged `claude/*` branches, and merge a PR when CI is green and its review passed.
Reply in ASD-STE100 Simplified Technical English, bottom line first. Use SBAR for handovers and status updates.
