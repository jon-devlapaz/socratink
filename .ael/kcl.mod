[package]
name = "socratink"
edition = "v0.13.3"
version = "0.1.0"

[dependencies]
ael = { path = ".gen/ael" }
packs = { path = ".gen/packs" }

[ael]
# Trial scope: the app under src/ and api/. Tooling, evals, agent skills and SDLC scripts are
# not modeled. Test files stay indexed for verifiers by AEL's default rules.
ignore = [
    "api/dist-modules.d.ts",
    "vite.config.ts",
    "vite.config.ui.ts",
    "scripts/**",
    "evals/**",
    "experiments/**",
    "formal/**",
    "runs/**",
    "stages/**",
    "_system/**",
    "_shared/**",
    ".claude/**",
    ".agents/**",
    ".tink/**",
]
