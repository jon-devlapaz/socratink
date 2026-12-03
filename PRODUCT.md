# Product

Socratink's direction is defined in the [North Star](NORTH-STAR.md).
This file describes the current application, not the full ambition.

## Implemented boundary

The app is a single-learner conversation with an AI learning partner. The code
and its checks say what is built; this file does not list features.

Conversations run through `src/server/durable/` with the teaching policy
(the tutor text, adapted from Jane Street's skill and now owned here, plus Socratink bindings) in `src/learning/` and model routing in `src/inference/`.

The owning implementation is `src/learning/`, `src/app.ts`, and their
linked UI, configuration, and server modules. Setup and software checks are
in [README.md](README.md).

## Direction and limits

The app serves individual learners. Speaking to an audience and arguing a
case with other people are later directions, not built capabilities.

The tutor rates subskill levels and mastery inside a conversation by the
skill's strict evaluation rules. That rating is the tutor's judgment, not an
external measurement, and the app does not establish learning effectiveness
or readiness for a particular learner population. It must describe observed
work and assistance accurately. Provider data-use and privacy claims require evidence
for the configured service; the app uses essential session cookies.

Use the North Star to choose future work. Keep implementation and validation
claims tied to the code and evidence that support them.

## Frontier

The frontier is `main` plus the [North Star](NORTH-STAR.md). The items below
are parked. They are not built capabilities and not commitments.

| Parked item | Where it lives |
| --- | --- |
| Recall widget: show a term, recall, then reveal | Issue #67, closed PR #68 |
| Phone development over plain http with a scripted tutor | Closed PR #63 |
| Invited beta access | Closed PR #50 |
| Retry-practice prototype and three requested-help cases | Operator archive, branches `personal-tutor` and `a-learner` |
| Harness comparison that selected Pi Durable | Operator archive, `harness-comparison.tar.gz` |
| Tinkery workflow scaffold | Operator archive, branch `ink-control-local` |
| Defend-it mode, spoken replies, magic-link sign-in, help guards | Issues #93, #48, #31, #32, #65 |

The operator archive is on the operator's machine: local branches named
`archive/2026-11-14/<name>` and `~/dev/archives/socratink-2026-11-14/`, which
holds a bundle, patches, and a `MANIFEST.md` with restore commands. A closed
PR keeps its commits on GitHub at `refs/pull/<number>/head`.
