# Socratink

Make the smallest complete change. Follow `CONSTITUTION.md`.
Scope `PRODUCT.md`, outcomes `NORTH-STAR.md`, tutoring `PEDAGOGY.md`, UI `DESIGN.md`, review `REVIEW.md`.
Verify behavior in code and tests. Flag policy conflicts.
While working, run only the tests for what you changed (`pnpm test:for`). Done means `pnpm check:fast` and `pnpm smoke` pass once on the final code; paste their output in your report. `pnpm check` runs serially.
Check hard-to-reproduce bugs and changes to learner data, credit or sign-in more, within `REVIEW.md`'s two reviews.
For logic fixes, show a failing test first, because a fix with no failing test can pass without fixing anything. Do not weaken tests to get green.
Run paid evals only through the `tutor-eval` GitHub workflow, because Jon's Approve tap there is the spend gate. Before one, copy `experiments/TEMPLATE.md`, fill it and commit it.
Ask before adding dependencies, changing schemas, authentication or deployment, or deleting tests or data, because these are hard to undo.
When checks pass, commit to your branch, push and open a PR. Never push to `main`.
Jon has already approved these, so do them without asking: dispatch `tutor-eval` runs in an agreed plan, delete merged `claude/*` branches, and merge with `gh pr merge --auto` once the review the project instructions require has passed.
A PR that touches `.github/`, `scripts/check*`, `.claude/`, `AGENTS.md` or `REVIEW.md` needs Jon's explicit yes, because these files decide what passes.
Reply in plain words, answer first, no em dashes. Use SBAR for handovers and status updates.
