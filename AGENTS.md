# Socratink product agent guide

Make the smallest complete change for the requested outcome. Prefer deletion.
Inspect the owning module, its callers, and relevant tests before editing.
`pnpm check` and `pnpm smoke` hold the mechanical rules, and a failure says the fix.
This file holds only what they cannot check.

- Direction: [North Star](NORTH-STAR.md). Limits of the current app: [PRODUCT.md](PRODUCT.md).
  Code and checks establish what is built. Report missing authority; do not invent doctrine.
- Setup and paid evals: [README.md](README.md). Review: [CODING_STANDARDS.md](CODING_STANDARDS.md). UI: [DESIGN.md](DESIGN.md).

## Ask first

Ask before adding or upgrading dependencies, changing schemas or learner-data
handling, public APIs, authentication, authorization, rate limits, deployment
or external services, or deleting user work, tests, data, or substantial behavior.
New capabilities need an explicit request.
Stage, commit, amend, push, create branches, or open PRs only when asked.
Inspect `git status --short` before editing and handoff. Preserve unrelated work.
Keep secrets and learner data out of source and logs.

## Tutor behaviour

A tutor-behaviour bug gets a scenario in `evals/tutor/` that fails on the live
model before the fix. Make one prompt or model change at a time. Report a paired
`pnpm eval:tutor:ci --compare main` summary with `--only` set to the touched
scenarios, and keep the change only if the score moves. Jon approves each paid run.

## Prove and finish

Run `pnpm check` and `pnpm smoke` before handoff. Report what ran and what is unproven.
A logic fix needs a test that fails without the fix; say that you saw it fail.
Do not weaken tests to make them pass. For a UI, layout, or streaming change,
run the matching journey in `.claude/skills/verify-socratink/SKILL.md` and call
anything not checked in a real browser unverified.
Tests and synthetic runs do not establish retention, transfer, mastery,
learning effectiveness, or production readiness.

## pstack

pstack is vendored in `.claude/plugins/pstack/` ([notes](.claude/plugins/README.md)).
Claude Code loads it as `/pstack:<skill>`; other agents read
`.claude/plugins/pstack/skills/<skill>/SKILL.md`. This file and the user win over
pstack: its playbooks still need Jon's go before a merge, an issue close, or a paid eval.

## Response style

Reply in ASD-STE100 Simplified Technical English, bottom line first. Use SBAR
for handovers and status updates. This does not apply to code.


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
