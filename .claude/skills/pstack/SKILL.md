---
name: pstack
description: Run a pstack skill (poteto-mode, no-comments, unslop, tdd, why, how, interrogate, principle-*, and the rest) in this repo. Use when the user names pstack or any pstack skill.
---

# pstack

pstack 0.15.50 is vendored, unchanged, in `.claude/plugins/pstack/`. This skill lets any Claude thread in the repo use it, also where the plugin is not installed.

1. Read `.claude/plugins/pstack/docs/harness/claude-code.md` once per session. It maps Cursor names (Task, AskQuestion, model slugs, `~/.cursor` paths) to Claude Code. `<pstack>` means `.claude/plugins/pstack`.
2. Read `.claude/plugins/pstack/skills/<name>/SKILL.md` for the skill the user named and follow it. `ls .claude/plugins/pstack/skills` lists all 59. Unsure which one fits: start with `poteto-help`, or `poteto-mode` for engineering work.
3. When a pstack skill says to run another pstack skill, read that skill's `SKILL.md` the same way.
4. For a `poteto-agent` or `comment-sicko` subagent, give a `general-purpose` agent the file in `.claude/plugins/pstack/agents/` as its brief.

`AGENTS.md` and the user's words win over pstack. Shipping, babysit, and autopilot playbooks still need Jon's go before a merge, an issue close, or a paid eval.
