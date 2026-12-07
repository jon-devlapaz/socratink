# Socratink

Make the smallest complete change for the requested outcome.
Follow the engineering principles in `CONSTITUTION.md`.
`pnpm check` and `pnpm smoke` hold the rules, and a failure says the fix.
`pnpm check:fast` runs the stages of `pnpm check` three at a time, in about 3 minutes. Use it while you work.
A logic fix needs a test that fails without the fix. Do not weaken tests.
Before a paid eval, copy `experiments/TEMPLATE.md`, fill it, and commit it.
Ask before adding dependencies or changing schemas, authentication, deployment, or deleting tests or data.
Stage, commit, or push only when asked.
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
