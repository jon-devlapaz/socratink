---
name: verify-cancel
description: Model-check that Cancel stops only the reply its own tab meant to stop (TLA+). Use before merging any change to Cancel, abort, recovery or submission admission in the chat client or server.
---

Run `pnpm verify:formal` (Java 11+). CI runs it on every PR. A failure prints how to read it. The model is `formal/CancelTarget.tla`.
