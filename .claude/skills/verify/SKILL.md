---
name: verify
description: Check a Socratink change before you commit or report it done. Use after every code change.
---

Run `pnpm check:fast` and `pnpm smoke`, and paste their output in your report.
For UI, streaming or transcript changes, also run the `verify-socratink` skill and save its screenshots.
For changes to Cancel, abort or recovery, also run the `verify-cancel` skill.
If a check fails, fix the cause. Do not weaken or skip the check.
