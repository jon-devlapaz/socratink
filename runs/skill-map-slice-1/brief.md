# Change brief: typed skill map, slice 1 (#290)

Fallback run with no Tinkery seed. Tinkery Shape could not draft a seed: the first draft was
refused (a Done-when line was not kept word for word), and the second failed with
"Pi output exceeded 32 KiB". Shape used 31 model responses in all. This departs from the
Tinkery flow; the operator's stage 3 decision below is the definition gate.

## Problem and outcome

Issue #290 replaces the tutor's ASCII skill map with a typed map. Slice 1 builds the data and
logic core only: valibot schemas, `draw_map` and `record_check` validation and execution,
a pure derivation function, and two new tables. The tools are built and tested but not given
to the tutor.

## Acceptance criteria

Each line is the coordinator's slice 1 Done-when line, unchanged:

- socratink_maps and socratink_checks are created on both Postgres and SQLite, with a test that writes and reads a map and its checks.
- No app code path updates or deletes a row in socratink_checks.
- draw_map validation rejects a cycle, a dangling door, a duplicate id, zero or two goal rooms, and an unreachable goal, each with a test.
- A re-draw that keeps a room keeps its id and its checks; the version goes up; old versions are kept.
- record_check validation rejects an unknown roomId, reasoned on a free check, and misconception on a correct check; code forces aided after a reveal on that room and unprompted: false on a card check.
- The derivation function has unit tests for each row of #290's derived table, including an aided correct answer that does not raise a level, a card answer without sound reasoning that does not count, a check right after a reveal that does not count, and a failed review that lowers a level.
- Unit tests cover each row of #290's Level evidence: aided correct reaches 3 not 4, placement never above 3, level 5 needs defend and teach_back, goal room clears only after every other room and the final checks.
- A room checked before its door opens is marked early and opens nothing.
- Replaying a judgment for the same learner submission stores one effective check (deterministic fixture).
- Stored checks carry server-set turn and at; tool input that sends either is ignored or rejected, with a test.
- A guest's map is still readable after they sign in (alias read, as History does).
- No log line contains a check row or misconception text.
- The tutor's tool list and prompt are unchanged (tools not registered yet).
- pnpm check passes.

## Constraints and exclusions

- Must: follow #290's Model, derived table and Level evidence. Jon approved the schema and learner-data decisions there.
- Must: tables follow `src/server/conversation-index.ts` (CREATE TABLE IF NOT EXISTS, setupOnce on Postgres, SQLite locally). Reads take owner ids plus guest aliases.
- Must: checks are append-only; one effective check per (conversation, submission, room).
- Must not: register the tools in `learningToolDefinitions`, change `chat-policy.ts`, `socratic-tutor.ts`, `behaviour-rules.ts`, any UI, the ASCII map or eval scenarios. No new dependency. No paid live eval.

## Agent interpretations (for Jon to review; answered to Tinkery Shape as agent)

1. Placement and wrong answers: a wrong check with a `misconception` shows the learner knows the term (level 1); with none it shows no footing (level 0). Partial placement sets 2, correct placement sets 3. Placement never exceeds 3 and never counts toward 4 or 5.
2. Recent-reveal window: `revealWindowTurns = 3`. A check whose turn is t to t+3 after a reveal on that room at turn t does not count toward 4 or 5 and is stored with `unprompted: false`.
3. Recovery after a failed review: the level is a fold over effective checks in order, one step at a time. Rising to 4 needs 2 counting checks on separate submissions since the room last fell, one of them an unprompted free recall. Level 5 needs a correct `defend` and a correct `teach_back` while at 4.
4. Aided: code sets `aided: true` when a reveal on that room is recorded at or after the turn the question was asked (here: within the window), whatever the input says.

## Approach

- `src/learning/skill-map.ts`: schemas, `validateMap`, `redrawMap` id carry-over, `validateCheckInput`, `deriveMap` (pure).
- `src/server/skill-map-store.ts`: Postgres and SQLite store with `saveMap`, `appendCheck` (INSERT ... ON CONFLICT DO NOTHING), `readMap(conversationId, ownerIds)`.
- `src/learning/skill-map-tools.ts`: `executeDrawMap` and `executeRecordCheck`, server context supplies submission, turn and time.
- Tests in `scripts/skill-map.test.mjs` and `scripts/skill-map-store.test.mjs`, wired into `pnpm check`.

## Risks and verification

- Postgres path runs only with Docker; the store test sets `DURABLE_TEST_POSTGRES=1` in its checklist check.
- Derivation semantics in the interpretations above are agent choices, not owner decisions.
- Not proven: any tutor behaviour, UI, learning effect, production readiness.
