# Vendored Claude Code plugins

## pstack

- What: [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan, MIT licence (`pstack/LICENSE`).
- Version: 0.15.50, from `cursor/plugins` commit `ee0b0d82edfc0b352f78943a4703b7866d0f98e6`.
- Source folder: `harness/pstack/claude-code`, the tree upstream generates for Claude Code. It leaves out `pstack/automations` (Cursor Automations only) and `pstack/assets` (logo).
- Local edits: none. Keep it that way so an update is a plain replace.

`.claude/settings.json` declares this folder as the `socratink` marketplace and enables `pstack@socratink`. Claude Code asks to install it when it first trusts the folder. Commands are prefixed: `/pstack:poteto-mode`, `/pstack:no-comments`. To load it by hand, run `/plugin marketplace add ./.claude/plugins`, then `/plugin install pstack@socratink`, or start with `claude --plugin-dir .claude/plugins/pstack`.

Claude threads where the plugin is not installed (such as cloud project threads) use the `pstack` router skill in `.claude/skills/pstack/`, which reads these files directly. Agents without plugins (Codex, Pi) read `pstack/skills/<name>/SKILL.md` directly and map Cursor names with `pstack/docs/harness/claude-code.md`.

The repo checks skip this folder (`check:file-size`, `test:unlisted`, knip). pstack's own tests run with Bun upstream.

### Update

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/cursor/plugins.git /tmp/cursor-plugins
git -C /tmp/cursor-plugins sparse-checkout set harness/pstack
rm -rf .claude/plugins/pstack
cp -R /tmp/cursor-plugins/harness/pstack/claude-code .claude/plugins/pstack
```

Then update the version and commit above and in `.claude-plugin/marketplace.json`.
