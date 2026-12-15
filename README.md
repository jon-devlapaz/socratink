# Socratink

Socratink helps one learner practice explaining an idea without AI later. It runs on
[Pi Durable](https://github.com/earendil-works/pi/tree/main/packages/durable).

[Product and scope](PRODUCT.md) · [Learning and measurement](NORTH-STAR.md) · [Tutor rules](PEDAGOGY.md) · [Interface](DESIGN.md)

## Run locally

Use the Node.js and pnpm versions specified in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev:phone` exposes the development server to the local network. The operator model defaults to an OpenAI-compatible endpoint at
`http://127.0.0.1:3001/v1`. Configure `JON_LOCAL_BASE_URL`, `JON_LOCAL_API_KEY`,
and optionally `JON_LOCAL_MODEL_ID` for your endpoint. Do not commit values.

Local conversation and authentication databases use separate SQLite files
under `.cache/`. Configuration owners are `src/config/database.ts`, `auth.ts`,
`session.ts`, and `src/inference/operator.ts`.

## In-app feedback

Set `VITE_MODEM_FEEDBACK_TOKEN` in `src/ui/.env.local` for local use. In Vercel,
set it on the Socratink project and build a new deployment. This channel token
is public and included in the browser build. Manage it in Modem under
Settings → Integrations → In-app feedback.

Open **Feedback** from the main menu. Guests can include a name and email.
For a signed-in user, Socratink uses the account email. The tutor can offer
to send a report through Modem and waits for the learner to approve the draft.

## Identity, models, and hosted configuration

The app creates a signed guest session. Its allowance is set by
`guestTurnLimit` in `src/config/guest-turns.ts` and leads to sign-in when OAuth
providers are configured. Google and GitHub sign-in use
the matching `*_CLIENT_ID` and `*_CLIENT_SECRET` settings plus
`AUTH_REDIRECT_BASE_URL`.

Conversations are scoped to the session user and permitted aliases.
Model routing is owned by `src/inference/`.

Merges to `main` deploy to production. A preview deploy alone does not.
Keep the database and `SESSION_SECRET` to preserve users, cookies, and history.

Production and Vercel deployments require `DATABASE_URL` and `SESSION_SECRET`.
Vercel uses AI Gateway unless `SOCRATINK_TUTOR_MODEL` is set. Gateway credentials come from
`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`. Without either, inference is
unconfigured: `/healthz` returns 503 and a send is refused with
`inference_unconfigured`. Non-Vercel runs keep the `JON_LOCAL_*` settings.

`SOCRATINK_TUTOR_MODEL` names an OpenAI model, for example a dated snapshot id, or a
Claude model (`claude-…`). When it is set, every tutor, probe and skill map call goes to
OpenAI's Responses API with `JON_LOCAL_API_KEY`, or to Anthropic's Messages API with
`ANTHROPIC_API_KEY` for a Claude model, on Vercel and locally. `SOCRATINK_TUTOR_EFFORT`
sets the reasoning effort (`minimal`, `low`, `medium` or `high`; default `low`).
Requests are sent with `store: false`. There is no fallback model: without the
key, inference is unconfigured. Unset the variable to return to the routes above.
Every learner gets that model. `SOCRATINK_TUTOR_MODEL_B` names a second tutor (OpenAI or Claude,
with its own key; never the AI Gateway). When both are set, the session lists both model ids and a
browser opened once with `?models=1` shows a Tutor pick in Settings; the pick goes with each message,
placement answer and gauntlet grade as `tutor: "b"`. Learners never see it: the old Tutor A/B row
confused them (Impeccable critique fix 10). Each `socratink_turn` line names the model used.
Each `socratink_turn` log line carries the turn's token counts.

A practice conversation links to its home map. A separate model call can
[grade an answer](src/server/skill-map-judge.ts); code applies the evidence
rules. Do not infer a grade from a successful chat response.

`pnpm north-star` reads stored checks and prints counts by learner hash.
See [what the counts mean](NORTH-STAR.md). `--since <date>` filters the inputs
before counting. `--later-hours <n>` changes reporting, not clearance or scheduling.

Every model call (tutor, map, grade, placement, gauntlet) writes a start and an end row to
`socratink_events`, with the whole request and reply and OpenTelemetry GenAI attribute names;
judging outcomes, skips included, get a row too ([trace-store.ts](src/server/trace-store.ts)).
A start with no end is a call that was cut off. For a study, give each participant a link
`/?invite=<code>` with an opaque code (`node -e "console.log(crypto.randomUUID())"`); keep which
code is which participant outside the app. `node scripts/trace-export.mjs <code>` prints that
learner's conversations, grades and events (read-only; output holds learner text).

Use private database connectivity. Local checks do not validate deployed
identity settings, external providers, multi-instance hosting, or suitability
for a particular learner population.

## Verify

Reproduce a failure before changing one thing. Decide what must improve and what
must not regress. Compare the same cases before and after. Keep the baseline if
results are inconclusive. For learning evidence, test the safe failure path too:
missing or slow reads, interruption, retry and reload where applicable. Check
both false credit and lost legitimate credit. Do not spend a turn or invent a
grade when a prerequisite fails before admission.

Use deterministic tests for records, browser replays for journeys and paired
evals for tutor behavior. Simulated students generate hypotheses. Only independent
human assessments can show what people retained. See [experiment history](experiments/LOG.md).

```sh
pnpm check
pnpm smoke
pnpm smoke:durable
pnpm test:durable:postgres
pnpm smoke:durable:postgres
pnpm verify:formal
pnpm audit --prod
```

`pnpm check` runs the current type, contract, build, and static-routing checks.
It also runs every `*.test.mjs` or `*.test.ts` file that no script reached from `check` names,
so a new test needs no script entry.
`pnpm smoke` starts local processes with a deterministic fake model provider;
it requires no external credentials. The complete command list is in
`package.json`. Builds write generated output to `dist/` and `dist/client/`.

Set `REVEAL_BROWSER=1` when running `pnpm smoke` to include browser interaction
checks. They use the `playwright` dev dependency; `CHROME_PATH` and
`PLAYWRIGHT_MODULE` can point to existing installations. Screenshots and results
are saved under `.cache/reveal/`.

`pnpm verify:formal` model-checks Cancel targeting with TLA+ (Java 11+; it
downloads a checksum-pinned `tla2tools.jar`). A failure prints how to read it.

To drive the real app as a learner in a browser (streamed replies, two tabs,
dropped streams) and save screenshot proof, run
`node .claude/skills/verify-socratink/control.mjs help`. It uses a scripted model by default.

To verify PostgreSQL restart and rollback, build the candidate and previous
revision in separate directories, then run:

```sh
pnpm smoke:postgres --candidate <candidate-root> --baseline <previous-root> --out .cache/postgres-proof
```

This needs a running Docker daemon and a locally available `postgres:17-alpine`
image. It creates and removes its own database container, uses synthetic OAuth
and model responses, and saves a report of session and conversation recovery.
The previous build runs against a disposable copy of that test data.

### Tutor behaviour eval

The tutor eval runs scripted learner conversations against the real tutor
model through the durable engine, tools, and consent card. It checks what the
learner sees: one question per turn, reveals marked with `mark_reveal`, no
internal notes (#136), and "just tell me" shown without a consent card (#133).
Rules live in `src/learning/behaviour-rules.ts`, each quoting the system prompt
sentence it tests; scenarios and checks live in `evals/tutor/`.
`pnpm test:tutor-eval` (part of `pnpm check`) proves each rule's check fails on a
scripted buggy tutor and passes a policy-following one, with a fake model.
The checks are text heuristics over synthetic runs: a pass does not establish
teaching quality or learning effectiveness.

**Paid evals:** first commit the [experiment plan](experiments/TEMPLATE.md) and get Jon’s approval. On the pushed branch, run:

```sh
pnpm eval:tutor:ci --compare main
```

It starts the `Tutor eval` workflow on the production model route (AI Gateway)
for the current branch and, with `--compare`, the same scenarios on a second
ref one after the other, so the two sides share the model and the hour. It
prints a link: Jon approves the run there ("Review deployments"), and nothing
is paid before that. It then waits, downloads the transcripts to
`.cache/tutor-eval/ci-<run>/`, and prints the comparison table, which also
appears on the run page. `--only a,b` picks scenarios (default `all`, the ones
every ref shares), `--runs` takes 1 to 5 (default 3), `--ref` names another
pushed ref, and `--no-wait` returns after printing the link. It refuses a ref
that is not on GitHub or differs from your local copy.
`--suite skill-map-gold` runs the skill map gold set (`evals/tutor/skill-map-gold.ts`,
3 repeats; the log starts with its most model calls) instead of the tutor scenarios, and
with `--compare` the summary shows the two results' fixed and broken items and gates.
`--suite skill-map-early` runs the early map test (`evals/tutor/skill-map-early.ts`, Sol
through the gateway, about 64 calls) and prints its results JSON in the run log.
Run paid tests this way, not on a laptop: the key stays in GitHub, so no stale
copy in `.env`, `.env.local` or the shell can win. Locally, never `source .env`;
the eval scripts read it themselves.

One-time setup, done once by Jon: create an AI Gateway API key in Vercel (team
settings, AI Gateway, API keys; a 1-year expiry and a monthly budget), then
store it as the `AI_GATEWAY_API_KEY` secret of the `tutor-eval` environment:

```sh
gh secret set AI_GATEWAY_API_KEY --env tutor-eval
```

`gh` asks for the value, so it never lands in shell history. The environment
requires Jon's approval and accepts only `main`, where the workflow runs; the
workflow's safety rules (no input in shell text, the key only in the model
steps, pinned actions) are checked by `evals/tutor/workflow.test.ts`.

**Run one on this machine.** `pnpm eval:tutor:doctor` says whether a paid run
can work here: the route, the credential and a 12-hour token's expiry, and one
tiny request with a tool. `pnpm eval:tutor:live --only a,b [--runs 3]` then
runs it: it loads `.env` and `.env.local` (the main checkout's too, from a git
worktree), prints the scope, warns on battery, and runs under `caffeinate` on
macOS. `--dry-run` prints the scope without calling a model; `--local` uses
the `JON_LOCAL_*` model instead of AI Gateway. Keep a long-lived
`AI_GATEWAY_API_KEY` in `.env`: a `VERCEL_OIDC_TOKEN` from `vercel env pull`
lasts about 12 hours. Ask Jon before a local paid run.
`pnpm eval:tutor --list` lists the scenarios.

**What stops a run that cannot work.** Before any conversation, the eval checks
the token's expiry and sends one tiny request with a tool; a refusal stops it
with the provider's reason. A run also stops at the first provider 401 or 403,
or after three conversations in a row fail on their first turn. Transcripts and
results go to `.cache/tutor-eval/`; a failed check exits 1, and a run that
could not start exits 2.

For an interaction check, start a conversation, complete an open-ended turn
and a question card, inspect the earlier-step trail, and reload to check
restoration. Check assistance markings when the tutor supplies target content.
These checks establish only the covered software behavior, not retention,
transfer, mastery, or learning effectiveness.

## Runtime failure alerts

The `Socratink runtime monitor` workflow checks production availability and
queries Vercel runtime errors and HTTP 5xx responses each time it runs. Failed or
incomplete reads fail the job and use GitHub Actions failure notifications.
The monitor uses Vercel's project log API and rejects responses with more
pages or truncated messages.
Enable email notifications for failed Actions runs in your GitHub settings.
The application logs constant failure categories for failed chat submissions
and recovery failures, including failures after an HTTP 202 admission. The
monitor publishes counts. A read that gets a busy (429) or server (5xx) answer is
retried once after one second. For each failed read, `readFailureReasons` lists a
fixed reason, such as `runtime: invalid JSON` or `requests: non-OK HTTP status 503`.
If no read fails, the monitor omits this field. `failures` counts each fixed
category from the app's `socratink_failure` lines, such as
`conversation_index_failed` (a History write failed) or `repeated_send` (the same
typed words right after a completed, visible reply, the usual sign of a lost
receipt; steering buttons and retries of an empty reply do not count). Counts are
keyed by fixed 10-minute buckets that ended inside the run's 45-minute read, so
every run that ends 10 to 45 minutes after a bucket starts reports it. For a
total, take the largest count per bucket across runs: a partial read reports
less, and a gap of 35 minutes or more between runs loses a bucket.
`node scripts/monitor-failure-totals.mjs --since YYYY-MM-DD [--until YYYY-MM-DD]`
does this through `gh`. It reads production runs, prints each category's total,
and counts the buckets no run read, which are missed counts, not zeros. `repeated_send` is a signal for error analysis, not an outage,
so it never fails the run. It never copies Vercel error
bodies, request paths, learner text, or credentials into public Actions logs.

Pi emits the same failure categories for model retries and interrupted turns.
Provider error bodies are not logged. Request failures get a generic response.

Configure `VERCEL_TOKEN` as an environment secret in `runtime-monitor`, which
is restricted to `main`. Use a token scoped to the Socratink Vercel project;
Vercel project-scoped tokens are not read-only. For a controlled preview drill,
use the separately reviewed `runtime-monitor-verification` environment and the
workflow's `preview_deployment` input. Never place this credential in source,
repository-wide secrets, or pull-request CI.

Vercel Schedules starts the production workflow every 15 minutes through the
private `api/runtime-monitor.ts` function. Hobby adds up to 15 minutes of delay.
The function only dispatches this workflow on `main`; preview deployments do
nothing. GitHub's own schedule remains a fallback. It produced gaps of 4–9
hours in November 2026, so it cannot cover the 45-minute log window alone.

Configure `MONITOR_GITHUB_TOKEN` as a sensitive **Production-only** environment
variable in the Vercel project `socratink-learner-app`, then deploy. Use a
fine-grained GitHub token limited to `jon-devlapaz/socratink` with
`Actions: read and write`. Enter it directly in Vercel; do not place it in
source, preview variables, or chat. Set an expiry and rotate it before that
date. This token can start and cancel repository workflows. It does not grant
code or secret access. The Vercel log token stays in GitHub.

After deployment, check the Vercel schedule's execution history and confirm
several automatic GitHub monitor runs. The private function has no public URL;
a public HTTP request must not dispatch a workflow. It logs only constant
failure categories. Dispatch failures return a failure status in the schedule
history; Vercel does not retry function targets. The GitHub fallback can report
those failures when it next runs.

The workflow also checks the previous successful production runtime scan.
If none started within 45 minutes, or GitHub history cannot be read, the job
fails. Preview drills cannot satisfy this check. The first run after a gap can
fail even when the current scan is clean; that clean scan lets the next run
recover. This reports a gap after execution resumes; it cannot send an alert
while both schedulers are stopped.

GitHub schedules activate only on the default branch and can be delayed or
dropped; public-repository schedules stop after 60 days without activity. The
45-minute query window deliberately overlaps runs; the same failure can alert
more than once. Vercel Hobby retains runtime logs for one hour, so a long
scheduler outage can lose evidence. The log API does not report gaps within
returned history. This is a basic failure monitor, not an on-call guarantee or
a check of model quality. It makes no model calls.

Vercel Schedules also runs the private `api/tutor-probe.ts` function once a day
at 13:00 UTC, in production only. It makes one real call through the same
gateway, model, key and output limit as a learner's turn, with the fixed prompt
"Reply with the single word: ok" and no learner data. After a 429 it waits 5
seconds and tries once more. A reply without text, a timeout after 60 seconds or
any other status logs `probe_failed` with the provider's HTTP status only. The
runtime monitor then fails its next run. The probe costs about one cent a month.
It checks the gateway, provider and request shape, not the chat engine.

Each Vercel preview build ends with the same call (`scripts/preview-probe.mjs`).
If it fails, the build fails and prints the provider's HTTP status only, so a
preview whose model call fails never reaches a taster. Production and local
builds call nothing. It costs one tiny call per preview build.
