# Socratink

Make the smallest complete change. Follow `CONSTITUTION.md`.
Scope `PRODUCT.md`, outcomes `NORTH-STAR.md`, tutoring `PEDAGOGY.md`, UI `DESIGN.md`.
Verify behavior in code and tests. Flag policy conflicts.
Run `pnpm check:fast` and `pnpm smoke`. `pnpm check` runs serially.
For logic fixes, show a failing test first. Never weaken tests.
Before paid evals, copy `experiments/TEMPLATE.md`, fill it, commit it and get Jon's approval.
Ask before adding dependencies, changing schemas, authentication or deployment, or deleting tests or data.
Stage, commit or push only when asked.
Reply in ASD-STE100 Simplified Technical English, bottom line first. Use SBAR for handovers and status updates.

<!-- AI-Native SDLC Router -->
## SDLC Workspace
- Read `_system/SDLC.md` for setup, evidence boundaries, and recovery.
- Inspect `python3 _system/scripts/sdlc.py status` before creating a run.
- Read `stages/<stage-name>/CONTEXT.md` before processing a stage.
- Keep factory references in `_shared/` unchanged during feature runs.
- Use separate worktrees or clones for code-writing runs.
- Stage skills: see the Skills section of the current stage's CONTEXT.md.
- Need a specialised skill mid-task? `tink-route --receipt runs/<slug>/skills.jsonl "<what you need>"` prints it on stdout; exit 1 means none fits, so continue without one.
<!-- End AI-Native SDLC Router -->
