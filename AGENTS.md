# Socratink

Make the smallest complete change for the requested outcome.
`pnpm check` and `pnpm smoke` hold the rules, and a failure says the fix.
A logic fix needs a test that fails without the fix. Do not weaken tests.
Ask before adding dependencies or changing schemas, authentication, deployment, or deleting tests or data.
Stage, commit, or push only when asked.
Reply in ASD-STE100 Simplified Technical English, bottom line first. Use SBAR for handovers and status updates.

## pstack

pstack is vendored in `.claude/plugins/pstack/` ([notes](.claude/plugins/README.md)).
Claude Code loads it as `/pstack:<skill>`; other agents read
`.claude/plugins/pstack/skills/<skill>/SKILL.md`. This file and the user win over
pstack: its playbooks still need Jon's go before a merge, an issue close, or a paid eval.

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
