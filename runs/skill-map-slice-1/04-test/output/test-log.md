
$ ["pnpm", "check"]
Already up to date
Done in 114ms using pnpm v11.1.1
$ pnpm check:file-size && pnpm check:structure && pnpm check:unused && pnpm check:types && pnpm test:chat-model && pnpm test:model-route && pnpm test:database-config && pnpm test:session && pnpm test:session-client && pnpm test:sign-in && pnpm test:auth-db && pnpm test:conversation-index && pnpm test:skill-map && pnpm test:guest-turns && pnpm test:oauth && pnpm test:questionnaire && pnpm test:present-question && pnpm test:reveal && pnpm test:reveal-ui && pnpm test:history && pnpm test:ask-before-reveal && pnpm test:conversation && pnpm test:chat-turns && pnpm test:live-reply && pnpm test:learner-text && pnpm test:sound-cues && pnpm test:menu && pnpm test:cross-tab && pnpm test:tool-card && pnpm test:thinking && pnpm test:chat-markdown && pnpm test:dictation && pnpm test:composer && pnpm test:steering && pnpm test:client-id && pnpm test:runtime-monitor && pnpm test:tutor-probe && pnpm test:tutor-eval && pnpm test:durable && pnpm test:unlisted && pnpm build && pnpm test:preview-probe && pnpm test:static-routing && pnpm test:feedback
$ node --test scripts/check-file-size.test.mjs && node scripts/check-file-size.mjs
▶ check-file-size command
  ✔ accepts source at or below the limit and ignores generated output (59.249459ms)
  ✔ reports oversized tracked and untracked source, including a last line without a newline (53.400042ms)
✔ check-file-size command (113.095667ms)
ℹ tests 2
ℹ suites 1
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 143.353333
File size check: 284 files within 1000 lines.
$ node --test scripts/check-structure.test.mjs && node scripts/check-structure.mjs
✔ postgres-setup-retries fails on the code behind #78 and #80 and names the fix (0.564917ms)
✔ postgres-setup-retries passes setup through setupOnce, SQLite-only stores and tests (0.539666ms)
✔ learner-text-owner fails on each past leak fix written outside the owner and names the fix (0.194542ms)
✔ learner-text-owner passes the owner, prompts that say "no text", and tests (0.056167ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 32.942666
Structure check: 2 rule(s) hold across 122 files.
$ knip --no-progress
$ tsc --noEmit
$ node scripts/chat-model.test.mjs
▶ resolveChatModel
  ✔ local defaults (0.451292ms)
  ✔ blank local settings (0.057666ms)
  ✔ production outside Vercel (0.030917ms)
  ✔ local settings with surrounding spaces (0.034584ms)
  ✔ a local operator using a gateway URL (0.034458ms)
  ✔ a gateway key on Vercel (0.034042ms)
  ✔ a Vercel identity token (0.295375ms)
  ✔ a gateway key alongside local and identity credentials (0.039709ms)
  ✔ no hosted credential (0.047875ms)
  ✔ a local credential alone on Vercel (0.04875ms)
✔ resolveChatModel (1.530292ms)
ℹ tests 10
ℹ suites 1
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3.633541
$ node --test scripts/model-route.test.mjs
▶ routingFromHeaders
  ✔ provider Headers with a fallback trail (0.527125ms)
  ✔ a mixed-case header in a plain object (0.043542ms)
  ✔ empty Headers (0.042458ms)
  ✔ a blank model name (0.040375ms)
  ✔ a model name with surrounding whitespace (0.041ms)
  ✔ a percent-encoded model name (0.036917ms)
  ✔ a model name with a malformed escape (0.034791ms)
  ✔ a fallback-count header without a routed model (0.058583ms)
✔ routingFromHeaders (1.248792ms)
▶ parseFallbackAttempts
  ✔ an absent count (0.113916ms)
  ✔ zero (0.04975ms)
  ✔ one with surrounding whitespace (0.031ms)
  ✔ a blank count (0.032041ms)
  ✔ a word (0.020875ms)
  ✔ a fractional count (0.018291ms)
  ✔ a negative count (0.020666ms)
  ✔ scientific notation (0.013541ms)
  ✔ a count with units (0.013458ms)
  ✔ one below the largest safe count (0.021417ms)
  ✔ the largest safe count (0.012583ms)
  ✔ the first unsafe count (0.011333ms)
  ✔ a twenty-digit count (0.011459ms)
✔ parseFallbackAttempts (0.523208ms)
▶ modelRouteFromMetadata
  ✔ absent metadata (0.0775ms)
  ✔ an array (0.020709ms)
  ✔ an empty record (0.055083ms)
  ✔ a requested model without a routed model (0.015208ms)
  ✔ a blank routed model (0.0115ms)
  ✔ a numeric model name (0.011209ms)
  ✔ a flat route with surrounding whitespace (0.017875ms)
  ✔ a nested route with a fallback (0.026084ms)
  ✔ conflicting nested and flat routes (0.01375ms)
  ✔ a non-record nested value (0.012334ms)
  ✔ a positive fractional count (0.012708ms)
  ✔ a zero fallback count (0.019458ms)
  ✔ a negative fallback count (0.013125ms)
  ✔ a fallback count below one (0.013083ms)
  ✔ a NaN fallback count (0.015083ms)
  ✔ an infinite fallback count (0.012666ms)
  ✔ a fallback count saved as text (0.016208ms)
✔ modelRouteFromMetadata (0.467792ms)
▶ modelRouteLabel
  ✔ an absent route (0.03075ms)
  ✔ a model with no fallbacks (0.312625ms)
  ✔ a model with one fallback (0.043792ms)
✔ modelRouteLabel (0.4295ms)
▶ modelRouteMetadata
  ✔ stores the route and its positive fallback count (0.049875ms)
  ✔ omits a zero count (0.021958ms)
✔ modelRouteMetadata (0.104833ms)
ℹ tests 43
ℹ suites 5
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 61.366583
$ node --test scripts/database-config.test.mjs
▶ resolveDatabaseTarget
  ✔ a local process without a database URL (0.482916ms)
  ✔ a blank local database URL (0.040583ms)
  ✔ a configured Postgres database (0.070834ms)
  ✔ a database URL with surrounding whitespace (0.055666ms)
  ✔ a configured production database (0.030834ms)
  ✔ a configured Vercel database (0.287375ms)
  ✔ a database URL that already names verify-full (0.048541ms)
  ✔ a database URL that opts into libpq semantics (0.067042ms)
  ✔ names verify-full for sslmode=prefer, which pg already treats as verify-full (0.1135ms)
  ✔ names verify-full for sslmode=require, which pg already treats as verify-full (0.069459ms)
  ✔ names verify-full for sslmode=verify-ca, which pg already treats as verify-full (0.042583ms)
  ✔ production without a database URL (0.159083ms)
  ✔ Vercel without a database URL (0.025833ms)
  ✔ a blank hosted database URL (0.020416ms)
✔ resolveDatabaseTarget (2.01725ms)
ℹ tests 14
ℹ suites 1
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 48.837042
$ node --test scripts/session.test.mjs
✔ fails closed in production or Vercel when SESSION_SECRET is missing (0.398083ms)
✔ uses SESSION_SECRET when configured and a local secret otherwise (0.052375ms)
✔ conversation ids are userId:nonce and reject foreign prefixes (0.087625ms)
✔ conversation ids honor aliases and ignore malformed alias entries (0.051792ms)
✔ rate limiter uses the injected clock and counter (0.065709ms)
✔ chat routes reject a foreign conversation id with 403 (12.65875ms)
✔ chat routes rate-limit a session with a fake clock (1.410125ms)
✔ signed session cookie is HttpOnly and named socratink-session (0.459791ms)
✔ session cookie payload is a versioned userId plus random nonce (0.1125ms)
✔ minted guest cookie carries a guest payload and reuses the session id (0.666291ms)
✔ privilege change kills the previous cookie bytes and keeps the owned id (2.175709ms)
✔ signed and Chat admission each consume exactly one shared allowance (0.767041ms)
✔ secure cookies follow only the hosted security environment (0.051459ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 81.486709
$ node --test scripts/session-client.test.mjs
✔ loadAuthProviders returns server flags and fails closed without providers (8.7035ms)
✔ readOrCreateSession mints a guest session when none exists (0.546584ms)
✔ loginErrorCopy explains known OAuth failures and ignores unknown codes (0.048917ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 56.989125
$ node --test scripts/sign-in-return.test.mjs scripts/login-provider-focus.test.mjs
✔ chromium light forced-colors=none: keyboard mark transfers and pointer clears it (3717.860459ms)
✔ chromium light forced-colors=active: keyboard mark transfers and pointer clears it (3582.526625ms)
✔ chromium dark forced-colors=none: keyboard mark transfers and pointer clears it (3465.460459ms)
✔ chromium dark forced-colors=active: keyboard mark transfers and pointer clears it (3513.886208ms)
✔ chromium: fresh pointer visits and Enter preserve provider destinations (6434.286292ms)
✔ chromium: a single enabled provider keeps a keyboard mark (610.788667ms)
✔ chromium: the same pixel assertion rejects the frozen no-mark baseline (336.658542ms)
✔ webkit light forced-colors=none: keyboard mark transfers and pointer clears it (3161.305542ms)
✔ webkit light forced-colors=active: keyboard mark transfers and pointer clears it (3089.893208ms)
✔ webkit dark forced-colors=none: keyboard mark transfers and pointer clears it (3091.263417ms)
✔ webkit dark forced-colors=active: keyboard mark transfers and pointer clears it (3081.873333ms)
✔ webkit: fresh pointer visits and Enter preserve provider destinations (6865.605041ms)
✔ webkit: a single enabled provider keeps a keyboard mark (783.721041ms)
✔ webkit: the same pixel assertion rejects the frozen no-mark baseline (291.307042ms)
1:42:32 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ guest return preserves saved conversation and session at 390px (1054.663542ms)
✔ guest return preserves saved conversation and session at 1280px (464.765291ms)
✔ a completed sign-in returns the unsent message once (614.808542ms)
✔ sign-in controls fit phone and desktop with enlarged text in both themes (855.33275ms)
✔ provider availability and OAuth start destinations stay unchanged (422.34525ms)
✔ 404 keeps destinations and uses Sign in, including without JavaScript (71.102042ms)
✔ known OAuth errors keep actionable feedback and unknown codes stay quiet (221.221416ms)
✔ original page rejects the reason, guest return and provider-label assertions independently (452.602625ms)
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 42236.980875
$ node --test scripts/auth-db.test.mjs
▶ resolveAuthConfig
  ✔ no providers (0.360334ms)
  ✔ a Google ID without a secret (0.046708ms)
  ✔ a GitHub secret without an ID (0.027958ms)
  ✔ a blank provider ID (0.029083ms)
  ✔ Google only (0.182459ms)
  ✔ GitHub with a custom redirect (0.050417ms)
  ✔ both providers (0.035708ms)
  ✔ spaces around the credentials (0.037417ms)
  ✔ a redirect with a trailing slash (0.043458ms)
  ✔ the hosted redirect on Vercel (0.052459ms)
  ✔ a local redirect to app.socratink.ai (0.164959ms)
  ✔ a local redirect to www.socratink.ai (0.034292ms)
  ✔ a local redirect to socratink.ai (0.035917ms)
✔ resolveAuthConfig (1.593542ms)
▶ resolveAuthStoreTarget
  ✔ a configured Postgres store (0.094125ms)
  ✔ the local auth database (0.024208ms)
  ✔ a missing hosted database (0.028167ms)
✔ resolveAuthStoreTarget (0.19475ms)
▶ SQLite AuthDb
  ▶ users
    ✔ reads a user by ID (2.666833ms)
    ✔ reads a user by email (1.343542ms)
    ✔ returns no user for an unknown ID (1.129708ms)
    ✔ returns no user for an unknown email (1.136125ms)
  ✔ users (6.388166ms)
  ▶ OAuth accounts
    ✔ stores an account with an email (1.540542ms)
    ✔ stores an account without an email (1.286584ms)
    ✔ uses both provider and subject to find an account (1.253333ms)
    ✔ updates an existing account with its new user and email (1.63025ms)
  ✔ OAuth accounts (5.786125ms)
  ▶ aliases
    ✔ lists only the aliases for the requested user (1.945584ms)
    ✔ looks up the owner of each guest alias (1.387042ms)
    ✔ alias lookups ignore a stored link whose source is a registered user (1.563ms)
    ✔ lists no aliases for an unknown user (0.724875ms)
    ✔ returns no owner for an unknown guest (0.752792ms)
    ✔ moves an existing alias to its new owner (1.550459ms)
  ✔ aliases (8.001833ms)
✔ SQLite AuthDb (26.148583ms)
✔ postgres auth store retries its table setup after a failed first attempt (0.198791ms)
ℹ tests 31
ℹ suites 6
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 85.012292
$ node --test scripts/conversation-index.test.mjs
✔ sqlite: the first admitted message names the conversation; later ones mark it used (1.440542ms)
✔ sqlite: lists only the given owners, newest first, and at most the limit (0.685417ms)
✔ sqlite: blank text and ids without an owner record nothing (0.116ms)
﹣ postgres: the first admitted message names the conversation; later ones mark it used (0.034166ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: lists only the given owners, newest first, and at most the limit (0.029709ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: blank text and ids without an owner record nothing (0.036291ms) # set DURABLE_TEST_POSTGRES=1
✔ route: only admitted messages are recorded, and only the owner and aliases can list them (14.142542ms)
✔ route: a failing index does not fail the turn (0.720208ms)
✔ postgres index shares one table setup between concurrent first calls and retries a failed one (0.163708ms)
ℹ tests 9
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 3
ℹ todo 0
ℹ duration_ms 82.652125
$ node --test scripts/skill-map.test.mjs scripts/skill-map-store.test.mjs
✔ sqlite: [tables] writes a map and its checks and reads them back (5.585375ms)
✔ sqlite: [append-only] the store has no update or delete, and a replayed row is not written twice (2.19975ms)
✔ sqlite: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (4.192917ms)
✔ sqlite: [replay] a replayed judgment of one submission is one effective check, after reopening too (3.4935ms)
✔ sqlite: [stamps] stored checks carry the server turn and time; input turn or at is rejected (2.156208ms)
✔ sqlite: [stamps] code forces aided after help on that room and unprompted false on a card (2.181209ms)
﹣ postgres: [tables] writes a map and its checks and reads them back (0.037208ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [append-only] the store has no update or delete, and a replayed row is not written twice (0.033541ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (0.055625ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [replay] a replayed judgment of one submission is one effective check, after reopening too (0.046333ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] stored checks carry the server turn and time; input turn or at is rejected (0.022083ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] code forces aided after help on that room and unprompted false on a card (0.01875ms) # set DURABLE_TEST_POSTGRES=1
✔ sqlite: [alias] a guest map is readable after the guest signs in, through History's aliases (0.849917ms)
✔ sqlite: [logs] no log line carries a check row or misconception text (0.424541ms)
▶ draw_map
  ✔ [draw-map] accepts a valid map and sets version 1 and target level 4 (0.636958ms)
  ✔ [draw-map] rejects a cycle (0.112834ms)
  ✔ [draw-map] rejects a dangling door (0.057583ms)
  ✔ [draw-map] rejects a duplicate id (0.046833ms)
  ✔ [draw-map] rejects zero goal rooms (0.04425ms)
  ✔ [draw-map] rejects two goal rooms (0.045958ms)
  ✔ [draw-map] rejects an unreachable goal (0.045083ms)
  ✔ [draw-map] rejects a self door (0.038833ms)
  ✔ [draw-map] rejects fewer than 4 rooms (0.1205ms)
  ✔ [draw-map] rejects a bad room id (0.082041ms)
  ✔ [draw-map] rejects replaces on a first draw (0.051083ms)
  ✔ [draw-map] a re-draw keeps the map id and raises the version (0.070875ms)
✔ draw_map (1.857916ms)
▶ record_check
  ✔ [record-check] accepts a valid check unchanged (0.335458ms)
  ✔ [record-check] rejects an unknown roomId (0.046ms)
  ✔ [record-check] rejects reasoned on a free check (0.03775ms)
  ✔ [record-check] rejects a misconception on a correct check (0.03425ms)
  ✔ [record-check] accepts a misconception on a wrong check (0.0415ms)
  ✔ [record-check] forces aided after a reveal on that room, whatever the input says (0.043917ms)
  ✔ [record-check] a reveal on another room or outside the window does not force aided (0.075458ms)
  ✔ [record-check] forces unprompted false on a card check (0.0395ms)
  ✔ [record-check] rejects turn and at in the tool input (0.061458ms)
✔ record_check (0.823667ms)
▶ derived table
  ✔ [derived] level comes from checks; no checks is level 0 (0.982375ms)
  ✔ [derived] cleared means level at or above the map target level (0.147459ms)
  ✔ [derived] open: no doors, or every room behind its doors cleared (0.146125ms)
  ✔ [derived] fogged: not open and not next to an open room (0.041625ms)
  ✔ [derived] you are here is the room of the latest check (0.05675ms)
  ✔ [derived] trail lists rooms in the order first checked, detours included (0.049417ms)
  ✔ [derived] helped: any reveal or aided check on the room (0.074458ms)
  ✔ [derived] an aided correct answer does not raise a level past 3 (0.035875ms)
  ✔ [derived] a card answer without sound reasoning does not count (0.329458ms)
  ✔ [derived] a check right after a reveal on that room does not count (0.065916ms)
  ✔ [derived] a failed review lowers the level by one and needs fresh evidence to rise again (0.065041ms)
  ✔ [derived] a wrong aided check does not lower a level (0.041708ms)
  ✔ [derived] last checked is the time of the latest counting check (0.146375ms)
  ✔ [derived] open misconception: wrong or partial with a misconception and no later correct unaided check (0.094458ms)
  ✔ [derived] confident error: a wrong check with confidence sure (0.044ms)
  ✔ [derived] one effective check per submission and room; a correction replaces it in place (0.047333ms)
✔ derived table (2.532792ms)
▶ level evidence
  ✔ [level] 0: a wrong answer with no misconception shows no footing (0.081083ms)
  ✔ [level] 1: a placement or a wrong answer that shows the learner knows the term (0.060209ms)
  ✔ [level] 2: a correct or partial answer of any kind (0.151416ms)
  ✔ [level] 3: an aided correct answer reaches 3, not 4 (0.0995ms)
  ✔ [level] placement never sets more than 3 and never counts toward 4 (0.115042ms)
  ✔ [level] 4: two counting checks on separate questions, one an unprompted free recall (0.104542ms)
  ✔ [level] 5 needs level 4 plus a correct defend and a correct teach_back (0.091833ms)
  ✔ [level] the goal room opens only when every other room is cleared (0.077ms)
  ✔ [level] the goal room clears only after every other room and all final checks pass (0.225792ms)
✔ level evidence (1.111583ms)
▶ early rooms
  ✔ [early] a room checked before its door opens is marked early and opens nothing (0.230166ms)
  ✔ [early] the same room checked after its door opens is not early and counts (0.063042ms)
✔ early rooms (0.3315ms)
ℹ tests 62
ℹ suites 5
ℹ pass 56
ℹ fail 0
ℹ cancelled 0
ℹ skipped 6
ℹ todo 0
ℹ duration_ms 86.9465
$ node --test scripts/guest-turns.test.mjs
✔ guest turn gate allows registered users without turn cap (13.867542ms)
✔ guest allowance is ten turns (0.08375ms)
✔ guest turn gate enforces 10-turn limit for guests and increments counter (3.599792ms)
✔ guest quota counts only admitted turns and survives raw downstream responses (2.56325ms)
✔ past the limit, only answers to an open card are admitted, for 4 more turns (#185) (3.123583ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 89.145834
$ node --test scripts/oauth.test.mjs
✔ OAuth login routes redirect with PKCE parameters and set oauth_state cookie (10.69175ms)
✔ OAuth callback rejects missing or invalid state parameters (0.61325ms)
✔ Google callback creates a new user from the guest session and keeps the session id (4.2435ms)
✔ Google callback links a returning guest to an existing account via alias (2.25425ms)
✔ switching between Google accounts keeps separate registered identities (1.973792ms)
✔ Google callback attaches a new provider to an existing email user (1.013042ms)
✔ Google callback rejects unverified email without touching the session (0.752625ms)
✔ GitHub callback creates a user from a verified primary email (0.972291ms)
✔ GitHub callback rejects when no email is verified (0.678916ms)
✔ GitHub email selection prefers verified non-noreply addresses (0.090084ms)
✔ GitHub callback accepts a verified secondary email when the primary is unverified (1.285917ms)
✔ OAuth callback redirects to auth_failed when token exchange fails (1.586458ms)
✔ OAuth callback rejects a mismatched state parameter (0.602042ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 93.627041
$ node --test scripts/questionnaire-ui.test.mjs
▶ parseQuestionnaireDefinition
  ✔ a complete card (0.81625ms)
  ✔ freeform input without choices (0.12275ms)
  ✔ missing card kind and submit label (0.0905ms)
  ✔ an extra card field (0.042167ms)
  ✔ zero items (0.036667ms)
  ✔ two items (0.0375ms)
  ✔ a name starting with a digit (0.030666ms)
  ✔ no choices or freeform input (0.04175ms)
  ✔ duplicate choice values (0.046375ms)
  ✔ a multi-select quiz (0.061667ms)
  ✔ a list of 7 choices (0.064ms)
  ✔ a list of 8 choices (0.037625ms)
  ✔ a list of 9 choices (0.032166ms)
  ✔ a submit label of length 0 (0.055208ms)
  ✔ a submit label of length 1 (0.033167ms)
  ✔ a submit label of length 2 (0.038625ms)
  ✔ a submit label of length 79 (0.030375ms)
  ✔ a submit label of length 80 (0.022625ms)
  ✔ a submit label of length 81 (0.032ms)
  ✔ a item name of length 0 (0.035083ms)
  ✔ a item name of length 1 (0.024625ms)
  ✔ a item name of length 2 (0.020292ms)
  ✔ a item name of length 63 (0.02025ms)
  ✔ a item name of length 64 (0.017584ms)
  ✔ a item name of length 65 (0.017833ms)
  ✔ a prompt of length 0 (0.022375ms)
  ✔ a prompt of length 1 (0.022792ms)
  ✔ a prompt of length 2 (0.022791ms)
  ✔ a prompt of length 319 (0.044458ms)
  ✔ a prompt of length 320 (0.020042ms)
  ✔ a prompt of length 321 (0.017667ms)
  ✔ a item description of length 0 (0.022625ms)
  ✔ a item description of length 1 (0.019334ms)
  ✔ a item description of length 2 (0.045375ms)
  ✔ a item description of length 399 (0.017833ms)
  ✔ a item description of length 400 (0.019083ms)
  ✔ a item description of length 401 (0.236708ms)
  ✔ a choice value of length 0 (0.0525ms)
  ✔ a choice value of length 1 (0.034666ms)
  ✔ a choice value of length 2 (0.032167ms)
  ✔ a choice value of length 119 (0.027709ms)
  ✔ a choice value of length 120 (0.022084ms)
  ✔ a choice value of length 121 (0.019708ms)
  ✔ a choice label of length 0 (0.031458ms)
  ✔ a choice label of length 1 (0.024084ms)
  ✔ a choice label of length 2 (0.01675ms)
  ✔ a choice label of length 159 (0.0145ms)
  ✔ a choice label of length 160 (0.019542ms)
  ✔ a choice label of length 161 (0.0185ms)
  ✔ a choice description of length 0 (0.025292ms)
  ✔ a choice description of length 1 (0.021125ms)
  ✔ a choice description of length 2 (0.016791ms)
  ✔ a choice description of length 259 (0.014333ms)
  ✔ a choice description of length 260 (0.019ms)
  ✔ a choice description of length 261 (0.027ms)
  ✔ a shortcut of length 0 (0.023917ms)
  ✔ a shortcut of length 1 (0.022917ms)
  ✔ a shortcut of length 2 (0.017792ms)
  ✔ a freeform label of length 0 (0.019833ms)
  ✔ a freeform label of length 1 (0.017792ms)
  ✔ a freeform label of length 2 (0.016333ms)
  ✔ a freeform label of length 159 (0.018583ms)
  ✔ a freeform label of length 160 (0.01575ms)
  ✔ a freeform label of length 161 (0.013417ms)
  ✔ a placeholder of length 0 (0.025583ms)
  ✔ a placeholder of length 1 (0.014417ms)
  ✔ a placeholder of length 2 (0.019458ms)
  ✔ a placeholder of length 179 (0.014959ms)
  ✔ a placeholder of length 180 (0.015667ms)
  ✔ a placeholder of length 181 (0.018ms)
✔ parseQuestionnaireDefinition (3.942125ms)
▶ questionnaireFromReplyData
  ✔ no data (0.059125ms)
  ✔ no writes (0.011ms)
  ✔ two cards (0.033333ms)
  ✔ a malformed last card (0.043459ms)
✔ questionnaireFromReplyData (0.196042ms)
▶ questionnaireFromParts
  ✔ no parts (0.034583ms)
  ✔ text followed by a card (0.027375ms)
  ✔ two cards mixed with text (0.05ms)
  ✔ a malformed last card (0.013583ms)
✔ questionnaireFromParts (0.158917ms)
▶ formatQuestionnaireAnswers
  ✔ a choice and freeform reasoning (0.084ms)
  ✔ reasoning with another choice, commas, and a line break (#259) (0.012667ms)
  ✔ reasoning without a choice (0.018041ms)
  ✔ the learner skips (0.010208ms)
  ✔ no answer for this item (0.00975ms)
  ✔ a hint replaces a selection and reasoning (0.009291ms)
  ✔ the learner chooses unknown (0.009459ms)
  ✔ a stored value with no matching label (0.013625ms)
  ✔ multiple selected values (0.010083ms)
✔ formatQuestionnaireAnswers (0.232416ms)
▶ sameQuestion
  ✔ accepts a different display order and shortcuts (0.075625ms)
  ✔ absent card (0.013917ms)
  ✔ different kind (0.009667ms)
  ✔ different prompt (0.00975ms)
  ✔ different description (0.20675ms)
  ✔ multiple selections allowed (0.008625ms)
  ✔ freeform input removed (0.008583ms)
  ✔ fewer choices (0.008083ms)
  ✔ different labels (0.0085ms)
✔ sameQuestion (0.411209ms)
ℹ tests 96
ℹ suites 5
ℹ pass 96
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 60.765709
$ node --test scripts/present-question.test.mjs scripts/question-choice-shuffle.test.mjs
▶ questionnaireFromPresentQuestion
  ✔ keeps an explicit choice value when later labels repeat (0.536584ms)
✔ questionnaireFromPresentQuestion (0.853291ms)
▶ looksLikeUnboxedChoices
  ✔ empty reply (0.368584ms)
  ✔ open question (0.20025ms)
  ✔ one choice after a prompt (0.115042ms)
  ✔ two numbered choices after a question (0.055ms)
  ✔ two lettered choices after a prompt (0.030833ms)
  ✔ two lettered choices without a prompt (0.029875ms)
  ✔ two bullets after a question (0.0655ms)
  ✔ blank line between choices (0.04625ms)
  ✔ four numbered choices with a long first option (0.0555ms)
  ✔ seven choices (0.458791ms)
  ✔ eight choices (0.026666ms)
  ✔ nine choices (0.017084ms)
  ✔ numbered explanation (0.021084ms)
  ✔ subskills before an open question (0.015875ms)
  ✔ fenced skill map before a question (0.018167ms)
  ✔ fenced commands before a question (0.014125ms)
  ✔ lettered choices inside a closing code block (0.02125ms)
  ✔ bold lettered choices, then a closing question (0.017084ms)
  ✔ lettered choices, then a closing question (0.014417ms)
  ✔ bold lettered choices (0.012209ms)
  ✔ lettered points, then a closing statement (0.021625ms)
✔ looksLikeUnboxedChoices (1.869959ms)
▶ presentQuestionRetryReason
  ✔ choices without a card (0.071209ms)
  ✔ choices after a failed card (0.033792ms)
  ✔ choices after another tool succeeded (0.01375ms)
  ✔ choices with a card (0.0175ms)
  ✔ failed card followed by a successful card (0.013542ms)
  ✔ choices still unboxed after a retry (0.020292ms)
  ✔ open question without a card (0.016583ms)
✔ presentQuestionRetryReason (0.251667ms)
✔ retries once when the card is written as JSON text instead of a call (#164) (0.028834ms)
✔ production cards: 4000 call-id first/retry pairs, each position within 120 of 1000 (125.512208ms)
ℹ first correct-choice counts: 1001, 972, 1025, 1002
ℹ retry correct-choice counts: 1077, 1005, 902, 1016
✔ replay keeps order but new calls vary identical cards; labels and values stay paired (1.35525ms)
✔ summary choices stay last in their original relative order (0.674167ms)
✔ self-contained unshuffled tool makes the production distribution regression fail (164.879375ms)
ℹ tests 34
ℹ suites 3
ℹ pass 34
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 346.220666
$ node --test scripts/reveal.test.mjs
▶ parseRevealDefinition
  ✔ a hint without a target (0.836041ms)
  ✔ a worked_example without a target (0.044625ms)
  ✔ a partial without a target (0.040875ms)
  ✔ a full_answer without a target (0.041209ms)
  ✔ an explicit answer request (0.066458ms)
  ✔ a declined answer request (0.025208ms)
  ✔ a string requested flag (0.0745ms)
  ✔ a number requested flag (0.03675ms)
  ✔ a null requested flag (0.038084ms)
  ✔ the published example (0.09475ms)
  ✔ a padded Unicode target (0.044875ms)
  ✔ an absent definition (0.029417ms)
  ✔ an empty record (0.033625ms)
  ✔ an unknown kind (0.019709ms)
  ✔ an extra property (0.022458ms)
  ✔ a blank target (0.037583ms)
  ✔ a 1-character target (0.03925ms)
  ✔ a 2-character target (0.027042ms)
  ✔ a 319-character target (0.018458ms)
  ✔ a 320-character target (0.013167ms)
  ✔ a 321-character target (0.0165ms)
✔ parseRevealDefinition (2.149208ms)
▶ revealFromParts
  ✔ no parts (0.036541ms)
  ✔ an unrelated part (0.015ms)
  ✔ two marks (0.015083ms)
  ✔ a mark followed by text (0.011583ms)
  ✔ a malformed final mark (0.016458ms)
✔ revealFromParts (0.141958ms)
▶ revealFromReply
  ✔ no reply data (0.032208ms)
  ✔ no reveal writes (0.023416ms)
  ✔ a later full answer after a hint (0.012292ms)
  ✔ a malformed final write after a hint (0.01175ms)
✔ revealFromReply (0.114875ms)
ℹ tests 30
ℹ suites 3
ℹ pass 30
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 53.879958
$ node --import tsx --test scripts/reveal-ui.test.mjs
✔ hint survives history and labels active and earlier supplied text (32.278708ms)
✔ worked_example survives history and labels active and earlier supplied text (3.046375ms)
✔ partial survives history and labels active and earlier supplied text (2.5465ms)
✔ full_answer survives history and labels active and earlier supplied text (2.237833ms)
✔ a reveal without supplied prose does not show a label (1.143167ms)
✔ an answered card shows its question and the answer shows as the learner's (1.048542ms)
✔ earlier steps preserve the learner’s literal symbols and line breaks (0.348ms)
✔ earlier steps show the original question after setup and keep it outside the tutor hint (1.163541ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 402.289
$ node --import tsx --test scripts/history-empty.test.mjs
1:43:18 AM [vite] (client) Re-optimizing dependencies because vite config has changed
▶ History through the production caller and chat surface
  ▶ guest
    ✔ exact empty heading (0.582208ms)
    ✔ one primary start action (0.296667ms)
  ✔ guest (199.306917ms)
  ✔ draft (164.90925ms)
  ✔ registered (162.681625ms)
  ✔ loading (211.630625ms)
  ✔ error (205.044583ms)
  ✔ populated (170.663334ms)
  ✔ legacy (170.843042ms)
✔ History through the production caller and chat surface (1606.542583ms)
✔ the former empty view fails the same assertions (8.178625ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1981.474458
$ node --test scripts/ask-before-reveal.test.mjs
✔ full_answer: see-it, intermediate text and restored pending choice (2382.07675ms)
✔ full_answer: try-once-more, intermediate text and restored pending choice (2062.859083ms)
✔ worked_example: see-it, intermediate text and restored pending choice (2308.527041ms)
✔ worked_example: try-once-more, intermediate text and restored pending choice (2060.158875ms)
✔ prose that answers a no-text correction never reaches the browser, live or settled (150.951958ms)
✔ Try once more hides a marked hint and settles only the corrected question (1687.4935ms)
✔ Try once more rejects repeated bad replies and can be retried after reopening (1528.57ms)
✔ an unmarked reply streams before settlement (299.379333ms)
✔ full_answer: an explicit answer request needs no consent card (492.464459ms)
✔ full_answer: a first message that asks a question and asks for the answer shows it with no card (#133) (1475.706292ms)
✔ full_answer: consent line keeps the default without a target (831.523125ms)
✔ full_answer: consent line never shows a target that states the answer (823.274792ms)
✔ worked_example: an explicit answer request needs no consent card (488.762416ms)
✔ worked_example: a first message that asks a question and asks for the answer shows it with no card (#133) (1497.357167ms)
✔ worked_example: consent line keeps the default without a target (827.75275ms)
✔ worked_example: consent line never shows a target that states the answer (826.713458ms)
✔ hint arrives without a consent card and keeps its provenance (498.933417ms)
✔ partial arrives without a consent card and keeps its provenance (492.683459ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 20862.444083
$ node --test scripts/conversation-client.test.mjs scripts/storage-failure.test.mjs scripts/storage-navigation-failure.test.mjs scripts/conversation-controls.test.mjs
✔ a reader ignores another tab’s turn and closes the stream when its own reply settles (11.729083ms)
(node:49589) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ reconnects back off when each connection closes after replaying the same pending turn (3.562166ms)
✔ recheck waits longer than a mid-stream FreeLLMAPI teaching reply (0.079125ms)
✔ forwards admission-read stream events to the conversation listener (0.646333ms)
✔ a 404 read leaves the admission in recovery without resending (0.144708ms)
✔ cancel before observed admission sends no Cancel and never enables resend (0.274125ms)
✔ a delayed admission after Cancel lets recheck stop that submission by id (0.160209ms)
✔ cancel during send waits for admission, then stops only that submission (0.143625ms)
✔ send interruption before observed admission recovers without resend (0.11025ms)
✔ cancel after admission waits for an aborted settlement before saying Canceled (0.118292ms)
✔ renders the reply when completion wins the cancel race (0.251333ms)
✔ a bounded abort failure becomes recoverable and never claims the reply stopped (0.085208ms)
✔ bare-id recheck does not complete a marker-only reply from prior-turn tools alone (0.094459ms)
✔ an admitted observation failure reattaches to the same submission without sending again (0.063458ms)
✔ reload hydrates an unsettled admission and reads only its submissionId without overlap (0.154208ms)
✔ restore without an unsettled admission returns to idle without sending (0.03075ms)
✔ openChatConversation namespaces and reuses the stored conversation id (0.426292ms)
✔ openChatConversation keeps a stored conversation id owned by an alias (0.044916ms)
✔ Retry resends exactly once only after an aborted settlement is confirmed (0.10325ms)
✔ a confirmed failed settlement can retry once (0.069625ms)
✔ not-admitted terminal state carries the envelope error code (0.08225ms)
✔ a confirmed not-admitted send can retry once (0.051542ms)
✔ a confirmed stop can send a different message without retrying the old one (0.056292ms)
✔ rejects every overlapping admission attempt (0.080416ms)
✔ rejects oversized learner messages before admission (1.980333ms)
✔ treats an empty assistant reply as a confirmed failure (0.068375ms)
✔ treats a marker-only assistant reply as a confirmed failure (0.034209ms)
✔ completes marker-only text when the reply includes a questionnaire (0.239959ms)
✔ startNewChatConversation stores a shared reset token before reload (0.0735ms)
✔ watchChatConversationReset syncs other tabs to the new conversation id (0.061333ms)
✔ watchChatConversationReset reloads when both keys already hold the same id (0.0525ms)
✔ cancel without an active request leaves the conversation idle (0.023708ms)
✔ recheck without an active request leaves the conversation idle (0.014083ms)
✔ acknowledging a completed reply permits the next message (0.053292ms)
✔ finishing a restore or acknowledging a reply leaves a recovered admission pending (0.047458ms)
✔ send reads the guest-turn count that the server sets on an admitted guest turn (0.499ms)
✔ the coordinator keeps the latest guest-turn count (0.037125ms)
▶ learnerMessageLengthError
  ✔ a message with 0 characters (0.267875ms)
  ✔ a message with 15999 characters (0.040125ms)
  ✔ a message with 16000 characters (0.050917ms)
  ✔ a message with 16001 characters (1.988292ms)
✔ learnerMessageLengthError (2.754292ms)
▶ chatRequestControls
  ✔ idle (0.337208ms)
  ✔ restoring (0.031708ms)
  ✔ waiting (0.033292ms)
  ✔ canceling (0.048625ms)
  ✔ outcome unknown (0.036875ms)
  ✔ completed (0.064417ms)
  ✔ aborted (0.055375ms)
  ✔ failed (0.023084ms)
  ✔ rejected (0.027083ms)
  ✔ guest allowance used (0.021125ms)
  ✔ guest card grace only (0.01625ms)
✔ chatRequestControls (0.879667ms)
▶ guestTurnsNotice
  ✔ not a guest, or no turn yet (0.081625ms)
  ✔ many turns left (0.019708ms)
  ✔ three left (0.0155ms)
  ✔ two left (0.01325ms)
  ✔ one left (0.013291ms)
  ✔ none left (0.012583ms)
  ✔ a card answered in grace (0.013084ms)
  ✔ the sign-in prompt already shows (0.014375ms)
✔ guestTurnsNotice (0.268541ms)
▶ chatTurnErrorMessage
  ✔ provider error (0.070167ms)
  ✔ nested setup error (0.019417ms)
  ✔ flat setup error (0.011541ms)
  ✔ a failed turn with a detail (0.012708ms)
  ✔ a failed turn without a detail (0.012292ms)
  ✔ a missing terminal event (0.011917ms)
  ✔ empty response (0.011208ms)
  ✔ non-object body (0.018125ms)
  ✔ missing error type (0.01275ms)
  ✔ invalid error type (0.011416ms)
✔ chatTurnErrorMessage (0.573959ms)
▶ ChatTurnError
  ✔ includes the submission ID in its diagnostic message (0.076875ms)
✔ ChatTurnError (0.09875ms)
▶ unsettledSubmissionFromHistory
  ✔ empty history (0.059416ms)
  ✔ message without a submission (0.013375ms)
  ✔ latest pending learner message (0.02475ms)
  ✔ assistant text after a pending learner message (0.013291ms)
  ✔ latest learner message has settled (0.014125ms)
✔ unsettledSubmissionFromHistory (0.162417ms)
1:43:41 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ page-wide blocked storage uses default preferences and keeps chatting (3154.541333ms)
✔ a failed saved-ID read explains reload uncertainty and keeps chatting (947.190125ms)
✔ a saved-ID quota failure explains reload uncertainty and keeps chatting (1846.116291ms)
✔ a readable retained ID is reused without promising reload recovery (964.693459ms)
✔ blocked: start preserves work and explains failure (3273.946042ms)
1:43:46 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: start rejects pre-fix navigation (2463.240042ms)
✔ blocked: history preserves work and explains failure (4559.990959ms)
1:43:55 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: history rejects pre-fix navigation (3944.793542ms)
✔ read: start preserves work and explains failure (2845.979625ms)
✔ read: start rejects pre-fix navigation (2448.071625ms)
✔ read: history preserves work and explains failure (4376.833042ms)
✔ read: history rejects pre-fix navigation (3917.836875ms)
✔ quota: start preserves work and explains failure (2871.556958ms)
1:44:14 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: start rejects pre-fix navigation (2411.115375ms)
✔ quota: history preserves work and explains failure (4398.097916ms)
1:44:22 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: history rejects pre-fix navigation (3914.48525ms)
ℹ tests 92
ℹ suites 6
ℹ pass 92
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 41629.077667
$ node --test scripts/chat-turns.test.mjs
✔ projects only visible learner and assistant turns from conversation history (1.410375ms)
✔ projects assistant tool calls from dynamic-tool parts (0.139208ms)
✔ keeps mark_reveal off the card and skips a reveal-only empty turn (0.090167ms)
✔ shows card answers and steering in the learner's own words (0.135541ms)
✔ only explicit Hint and Try on my own keep a draft attached to the same question (0.229917ms)
✔ I don't know keeps the draft only when the same card comes back (0.127875ms)
✔ history pairs a card answer with the card it answers (0.070334ms)
✔ a card answer shows the choice and the reasoning as two labelled parts (0.280541ms)
✔ an older multiple-choice answer whose reasoning starts with a label shows intact (0.10475ms)
✔ an older single-choice answer shows one choice and the reasoning as typed (0.105167ms)
✔ a saved card answer shows its submitted fields with the question it answers (0.138583ms)
✔ dedupes only an adjacent failed or aborted learner retry with the same text (0.072792ms)
✔ dedupes a contiguous aborted submission group with a partial assistant before its retry (0.045ms)
✔ preserves a non-adjacent failed same-text attempt across another exchange (0.043125ms)
✔ splits the latest learner and closing reply into the current beat (0.044375ms)
✔ groups earlier turns into learner-started steps (0.040834ms)
✔ displayLabel for Assistant (0.030542ms)
✔ displayLabel for You (0.013667ms)
✔ displayLabel for Error (0.010792ms)
✔ a conversation with no replies keeps the learner turns current (0.027209ms)
✔ an error closes the latest learner turn (0.020666ms)
✔ adjacent completed submissions retain the same learner words (0.052125ms)
✔ projects the routed model from assistant response metadata (0.042875ms)
✔ skips marker-only assistant history rows after stripping (0.024708ms)
✔ strips internal assistant markers before history is shown (0.023542ms)
✔ assistant text removes only parentheticals or sentences naming internal tools (0.723875ms)
✔ a reply after Try once more shows only the question, never notes on the reveal (#136) (0.104ms)
✔ learnerVisibleText removes stacked internal markers (0.019ms)
✔ a marked help action stays an action after reload and an unmarked answer keeps its words (0.290708ms)
✔ history keeps a failed help tap when the next submission has the same typed words (0.054792ms)
✔ retries dedupe only when they used the same button on the same card (0.043708ms)
ℹ tests 31
ℹ suites 0
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 65.8875
$ node --test scripts/live-reply.test.mjs
✔ live text from the server events equals the settled reply text, across text, tool call, text (1.685291ms)
✔ a reply of several messages shows its last, as the settled reply does (0.074ms)
✔ leading markers are stripped when complete and held while half-arrived (0.097667ms)
✔ live text hides completed and unfinished bookkeeping that names internal tools (0.848125ms)
✔ only text deltas reach the learner; reasoning and other events do not (0.358875ms)
✔ a mark_reveal call marks the live text as soon as it arrives (0.2285ms)
✔ text the server would still check for an unmarked reveal waits for the mark (0.118ms)
✔ a reveal cue mid-stream freezes the text already shown until the mark arrives (0.074583ms)
✔ a turn held from its start still shows nothing (0.070125ms)
✔ a question card takes the text's own question away once it arrives, as the settled reply does (#163) (0.188167ms)
✔ a repeated message start preserves the text already received (0.04375ms)
✔ a malformed second mark preserves the last valid reveal (0.063625ms)
✔ the latest valid reveal describes the live reply (0.046708ms)
✔ a settled submission with no assistant reply has no text or data (0.02875ms)
✔ the settled reply joins text and keeps ordered data and metadata from its last message (0.047833ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 63.560458
$ node --test scripts/learner-text.test.mjs
✔ #25 a leading marker never reaches the learner, live or settled (1.839709ms)
✔ #117 reasoning in closed think tags never reaches the learner, live or settled (0.209042ms)
✔ #117 reasoning in an unclosed think tag never reaches the learner, live or settled (0.154834ms)
✔ #116 a tool name in bookkeeping never reaches the learner, live or settled (0.452333ms)
✔ #131 a literal "(no text)" never reaches the learner, live or settled (0.089834ms)
✔ #136 a reveal note never reaches the learner, live or settled (0.164417ms)
✔ #164 a present_question call written as text never reaches the learner, live or settled (1.182125ms)
✔ a broken card input written as the whole reply never reaches the learner, live or settled (0.143125ms)
✔ a mark_reveal input written as the reply after See it never reaches the learner, live or settled (0.127625ms)
✔ a mark_reveal input written before the reveal never reaches the learner, live or settled (0.18575ms)
✔ a reveal note in the reply itself (first live eval wording) never reaches the learner, live or settled (0.252333ms)
✔ text beside a question card drops the questions it ends on and keeps the feedback (#163) (0.989291ms)
✔ a reply gives help and then ends on its question only when the question comes last (#163) (0.058333ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66.270833
$ node --test scripts/sound-cues.test.mjs
1:44:23 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ Sound defaults off and the plain menu toggle saves its state (3558.3555ms)
✔ saved Sound on requires a user gesture before audio can start (448.534167ms)
✔ one fresh reply ticks only after completion, quietly and briefly (1847.740041ms)
✔ marked assistance stays silent for hints and supplied answers (2497.920708ms)
✔ restored history and recovered completion stay silent (722.408291ms)
✔ Sound off stays silent, including when turned off during a reply (3011.263375ms)
✔ reduced motion stays silent even when changed during a reply (1853.234625ms)
✔ duplicate completion delivery produces one tick total (1830.078292ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15951.870916
$ node --test --test-concurrency=1 scripts/menu-control-accessibility.test.mjs scripts/menu-focus-return.test.mjs scripts/large-text-dialogs.test.mjs
1:44:39 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ 32 px browser font: local draft warning and actions (3330.788917ms)
✔ 32 px browser font: question-card warning and actions (2621.843958ms)
✔ 32 px browser font: History return stays visible and works (1189.004334ms)
✔ frozen old layout fails the same horizontal containment check (678.676041ms)
✔ menu and sound expose their state at 390px (897.887041ms)
✔ menu and sound expose their state at 1280px (467.605167ms)
✔ the same assertions reject old controls and incorrect pressed states (30242.422875ms)
✔ menu returns focus to the accessible opener at 390px (2391.802458ms)
✔ menu returns focus to the accessible opener at 1280px (367.654917ms)
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 43061.9105
$ node --test scripts/cross-tab.test.mjs scripts/start-over-empty-session.test.mjs scripts/start-over-work-at-risk.test.mjs scripts/start-over-loss-description.test.mjs
✔ an idle tab shows a turn another tab finished, without a reload (#177) (1340.352792ms)
✔ a tab told "Not sent" keeps its Retry notice when the other tab finishes (1394.178917ms)
✔ Start over does nothing when both tabs and the conversation are empty (2366.996542ms)
✔ Start over still warns about a real composer draft and cancel keeps it (1979.888084ms)
✔ loss description names local work honestly and cancel preserves it (2538.859208ms)
✔ loss description names other-tab work honestly and cancel preserves it (2227.423ms)
✔ loss description names card work honestly and cancel preserves it (2034.472167ms)
✔ loss description names past work honestly and cancel preserves it (2136.279709ms)
✔ other-tab protection uses all work, not just the composer (2718.001ms)
✔ card protection uses all work, not just the composer (2977.867834ms)
✔ other-tab protection rejects a composer-only detector (1732.165375ms)
✔ card protection rejects a composer-only detector (2473.66475ms)
✔ past turns with no unsent work still need confirmation and cancel retains them (2029.710791ms)
✔ another tab clearing its draft makes the session empty again (3176.66225ms)
✔ another tab reloading restores its draft and warning (2184.5765ms)
✔ closing a draft tab removes its work flag (1718.17125ms)
✔ empty work is stored only as a boolean flag and timestamp, never as text or answers (415.2085ms)
✔ card work is stored only as a boolean flag and timestamp, never as text or answers (407.348625ms)
✔ blocked storage keeps a conservative warning instead of assuming other tabs are empty (1761.419417ms)
✔ a suspended page keeps its flag and refreshes it on pageshow (3564.569ms)
✔ a different learner's work flag does not make this learner's session nonempty (1783.127709ms)
✔ confirmed Start over resets both tabs and clears their work flags (3292.616125ms)
✔ malformed and expired empty flags do not warn on an empty session and are removed (1772.883542ms)
✔ an expired flag with work, as from a frozen tab, still warns and is removed only on confirm (1952.042125ms)
✔ confirmed Start over removes expired flags without touching another learner (1951.150333ms)
✔ idle live flags refresh past expiry and disposal removes listeners and heartbeat (389.762833ms)
ℹ tests 26
ℹ suites 0
ℹ pass 26
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 36502.702375
$ node --test scripts/tool-card.test.mjs
✔ projects dynamic-tool parts into name, state, and output (0.569042ms)
✔ stream events advance one tool from running to done or failed (0.11625ms)
✔ a late input event does not reopen a settled tool (0.039333ms)
✔ formatToolOutput with plain text (0.02925ms)
✔ formatToolOutput with object output (0.029208ms)
✔ formatToolOutput with null (0.029709ms)
✔ formatToolOutput with undefined (0.030917ms)
✔ formatToolOutput with a bigint (0.028125ms)
✔ formatToolOutput with 7999 characters (0.042834ms)
✔ formatToolOutput with 8000 characters (0.049667ms)
✔ formatToolOutput with 8001 characters (0.035167ms)
✔ toolStateLabel for running (0.037167ms)
✔ toolStateLabel for done (0.018667ms)
✔ toolStateLabel for failed (0.017125ms)
✔ a failure received before its input shows the error under a generic tool name (0.042875ms)
✔ a failed question tool still shows the error (0.033209ms)
✔ a tool with no output has nothing to show (0.020625ms)
✔ keeps present_question output off the card once the form is up (0.03325ms)
✔ keeps mark_reveal off the card, and present_question once the form is up (0.050917ms)
ℹ tests 19
ℹ suites 0
ℹ pass 19
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 58.431042
$ node --test scripts/thinking.test.mjs
✔ the pending browser snapshot contains only public message and settlement fields (0.526542ms)
✔ the settled browser snapshot contains only public message and settlement fields (0.073084ms)
✔ live events stream reply text only, even while reasoning arrives first (0.114167ms)
✔ a reveal call reaches the browser before the text it labels, even in one poll (0.086709ms)
✔ a failed tool sends its error once across repeated polls (0.070208ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 50.284
$ node --import tsx --test scripts/chat-markdown.test.mjs
✔ malformed table-like text terminates and remains readable (41.802417ms)
✔ each code copy control resets independently (30.920791ms)
✔ repeated copies reset once and destroyed renderers clear pending resets (5.9085ms)
✔ a clipboard write resolved after destroy cannot schedule a stale reset (2.565959ms)
✔ a clipboard write resolved after update cannot schedule a stale reset (3.141792ms)
✔ a rejected clipboard write does not announce a successful copy (2.380417ms)
✔ treats raw HTML as paragraph text (0.124542ms)
✔ rejects unsafe hrefs and keeps http(s), mailto, and relative links (0.08875ms)
✔ keeps parentheses inside markdown link hrefs (0.090083ms)
✔ keeps pipes inside inline code and escaped cells (0.199ms)
▶ parseMarkdownBlocks
  ✔ blank input (0.068875ms)
  ✔ a paragraph with Windows line breaks (0.032625ms)
  ✔ a first-level heading (0.017833ms)
  ✔ a sixth-level heading (0.013917ms)
  ✔ seven heading markers (0.018125ms)
  ✔ a quote on two lines (0.013917ms)
  ✔ two hyphens (0.012ms)
  ✔ three hyphens (0.011917ms)
  ✔ a code fence with a language (0.017375ms)
  ✔ an open code fence (0.013375ms)
  ✔ a continued list item (0.029083ms)
  ✔ a change from ordered to unordered items (0.028083ms)
  ✔ table rows with missing and extra cells (0.052792ms)
✔ parseMarkdownBlocks (0.4785ms)
▶ parseInline
  ✔ empty text (0.040125ms)
  ✔ plain Unicode (0.017916ms)
  ✔ an escaped marker (0.014958ms)
  ✔ an unfinished code span (0.013458ms)
  ✔ literal formatting in a code span (0.013ms)
  ✔ strong text (0.017917ms)
  ✔ emphasized text (0.036209ms)
  ✔ strong and emphasized text (0.015333ms)
  ✔ underscores in an identifier (0.022042ms)
  ✔ a link with formatted text (0.0165ms)
  ✔ image alt text (0.011708ms)
  ✔ an unfinished link (0.011ms)
✔ parseInline (0.306666ms)
▶ compactMarkdownText
  ✔ empty text (0.038792ms)
  ✔ a heading and paragraph (0.037084ms)
  ✔ a quote with inline code (0.013375ms)
  ✔ a list with emphasis and a link (0.022708ms)
  ✔ a code block with extra whitespace (0.012708ms)
  ✔ a table with inline formatting (0.022459ms)
  ✔ a separator between two paragraphs (0.0205ms)
✔ compactMarkdownText (0.21075ms)
▶ safeHref
  ✔ a blank address (0.028292ms)
  ✔ a document name containing whitespace (0.009833ms)
  ✔ a URL with outer whitespace (0.01075ms)
  ✔ a plain HTTP address (0.010542ms)
  ✔ an uppercase HTTP scheme (0.009417ms)
  ✔ a relative document (0.008708ms)
  ✔ a query on the current page (0.017333ms)
✔ safeHref (0.13875ms)
✔ an empty update hides the previous turn and the next update restores it (2.107209ms)
✔ copy writes the text of the selected code block (4.925792ms)
ℹ tests 51
ℹ suites 4
ℹ pass 51
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 464.449083
$ node --test scripts/dictation.test.mjs
✔ detects unprefixed, prefixed, and unsupported constructors (0.524125ms)
✔ starts synchronously from click and projects starting, listening, stopping, and idle (0.589792ms)
✔ a final Send message command strips itself and submits once after end (0.386791ms)
✔ removes interim words withdrawn by the speech service before the final send command (0.1435ms)
✔ matches only Send message in final command position (0.045334ms)
✔ voice send fails closed for empty, non-command, and errored transcripts (0.250375ms)
✔ trusted typing, paste, and composition edits preserve their value and invalidate late results (0.131ms)
✔ a starter change takes precedence over a late dictation result (0.055583ms)
✔ stopForReview blocks active submission until recognition ends (0.077667ms)
✔ dictation waits two seconds for recognition to end before it aborts capture (0.251916ms)
✔ cancel and request locking abort capture and ignore late events (0.07375ms)
✔ permission denial disables dictation for the page session and never restarts (0.084ms)
✔ unexpected end and backgrounding never leave a false listening state (0.047958ms)
✔ destroy removes listeners, aborts capture, and prevents late mutation (0.032125ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 55.889542
$ node --test --test-concurrency=1 scripts/composer-tap-focus.test.mjs scripts/composer-draft-selection.test.mjs scripts/composer-long-draft.test.mjs
✔ chromium 390x664: blank taps preserve draft and caret (793.775041ms)
✔ chromium 375x667: blank taps preserve draft and caret (530.1405ms)
✔ webkit 390x664: blank taps preserve draft and caret (908.386ms)
✔ webkit 375x667: blank taps preserve draft and caret (740.832959ms)
✔ a late dictation result preserves the selected starter and the learner’s words (758.930125ms)
✔ chromium 390x664: the line being typed stays above the fade (726.890458ms)
✔ chromium 375x667: the line being typed stays above the fade (502.59825ms)
✔ webkit 390x664: the line being typed stays above the fade (788.641459ms)
✔ webkit 375x667: the line being typed stays above the fade (790.962167ms)
✔ chromium 390x664: composer touch actions (864.270375ms)
✔ chromium 390: unsupported speech and noninteractive composer (494.5715ms)
✔ chromium 390: old inert-footer behavioral baseline rejects touch typing (5469.810291ms)
✔ chromium 375x667: composer touch actions (654.271666ms)
✔ chromium 375: unsupported speech and noninteractive composer (492.645625ms)
✔ chromium 375: old inert-footer behavioral baseline rejects touch typing (5480.400084ms)
✔ webkit 390x664: composer touch actions (806.820208ms)
✔ webkit 390: unsupported speech and noninteractive composer (665.856542ms)
✔ webkit 390: old inert-footer behavioral baseline rejects touch typing (5696.024709ms)
✔ webkit 375x667: composer touch actions (802.283583ms)
✔ webkit 375: unsupported speech and noninteractive composer (661.291958ms)
✔ webkit 375: old inert-footer behavioral baseline rejects touch typing (5676.301958ms)
ℹ tests 21
ℹ suites 0
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 35149.304666
$ node --test scripts/steering.test.mjs
▶ formatSteeringMessage
  ✔ a smaller step (0.210583ms)
  ✔ an unaided attempt (0.036458ms)
✔ formatSteeringMessage (0.571542ms)
▶ steeringSaidText
  ✔ a smaller step (0.073583ms)
  ✔ an unaided attempt (0.028667ms)
  ✔ learner-authored text (0.298167ms)
  ✔ a prefix without the instruction (0.028292ms)
  ✔ empty text (0.040209ms)
✔ steeringSaidText (0.587041ms)
▶ turnSnippetToCopy
  ✔ text selected (0.064541ms)
  ✔ only spaces selected (0.036875ms)
  ✔ no selection (0.037459ms)
  ✔ empty turn (0.02475ms)
✔ turnSnippetToCopy (0.246416ms)
ℹ tests 11
ℹ suites 3
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 50.269416
$ node --test scripts/client-id.test.mjs
(node:50493) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ openChatConversation makes a conversation id without crypto.randomUUID (1.662958ms)
✔ a secure browser creates a standard UUID (0.155459ms)
✔ a feedback ID retains the timestamp and sets the UUID version and variant bits (0.076458ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 65.349042
$ node --test scripts/runtime-monitor.test.mjs scripts/monitor-dispatch.test.mjs scripts/monitor-cadence.test.mjs
▶ checkMonitorCadence
  ✔ recent scan (10.518209ms)
  ✔ just inside the 45-minute boundary (0.370333ms)
  ✔ 45-minute boundary (0.222416ms)
  ✔ stale scan (0.188875ms)
  ✔ recovery uses successful scan from failed workflow (0.28425ms)
  ✔ current run cannot hide gap (0.172583ms)
  ✔ preview cannot hide gap (0.185541ms)
  ✔ newer failed scan does not hide older success (0.142042ms)
  ✔ later run order does not hide fresh rerun (0.132625ms)
  ✔ no prior runs (0.104958ms)
  ✔ no successful scan (0.098833ms)
  ✔ preview only (0.083333ms)
  ✔ missing timestamp (0.113792ms)
  ✔ invalid timestamp (0.092125ms)
  ✔ future timestamp (0.069792ms)
  ✔ wrong branch (0.046709ms)
  ✔ unfinished run (0.120833ms)
  ✔ invalid run id (0.417ms)
  ✔ missing runs (0.046583ms)
  ✔ more than 10 runs (0.0465ms)
  ✔ missing jobs (0.074625ms)
  ✔ incomplete job list (0.062125ms)
  ✔ missing steps (0.061208ms)
  ✔ malformed JSON (0.057666ms)
  ✔ HTTP failure (0.105833ms)
  ✔ network failure (0.04775ms)
  ✔ oversized response is canceled (0.30075ms)
  ✔ missing token sends no request (0.027625ms)
  ✔ invalid current run sends no request (0.023125ms)
  ✔ bounded 10-run search (0.205834ms)
✔ checkMonitorCadence (15.1915ms)
▶ monitor-cadence command
  ✔ a recent scan (35.762042ms)
  ✔ a private error returned by GitHub (25.528791ms)
  ✔ a missing token (24.368083ms)
✔ monitor-cadence command (85.758584ms)
▶ runtime monitor dispatch
  ✔ production (9.349291ms)
  ✔ preview (0.315792ms)
  ✔ missing environment (0.265084ms)
  ✔ public request (0.222958ms)
  ✔ wrong schedule (0.258459ms)
  ✔ wrong method (0.207125ms)
  ✔ missing credential (0.201333ms)
  ✔ denied dispatch (0.814583ms)
  ✔ redirect rejected (0.267375ms)
  ✔ unexpected success body (0.270792ms)
  ✔ network failure (0.186083ms)
✔ runtime monitor dispatch (13.2075ms)
✔ schedule is private and fits the current Hobby interval (2.1735ms)
▶ checkRuntimeLogs
  ✔ clean (10.366375ms)
  ✔ HTTP202 retains runtime errors with context (0.336208ms)
  ✔ HTTP5xx without runtime logs (0.247042ms)
  ✔ the pg SSL warning is a runtime error (0.213333ms)
  ✔ other warning is a runtime error (0.292792ms)
  ✔ malformed JSON (0.206167ms)
  ✔ API error body (0.158375ms)
  ✔ truncated message (0.15075ms)
  ✔ more pages (0.127334ms)
  ✔ missing pagination (0.12125ms)
  ✔ missing rows (0.102ms)
  ✔ 100 rows (0.16275ms)
  ✔ first instant in the window (0.090292ms)
  ✔ one millisecond before the window (0.435875ms)
  ✔ last instant in the window (0.117792ms)
  ✔ one millisecond after the window (0.079208ms)
  ✔ over 100 rows (0.103541ms)
  ✔ oversized body is canceled (0.40475ms)
  ✔ missing error logs (0.09075ms)
  ✔ unused extra timestamp type (0.079708ms)
  ✔ stale row (0.071667ms)
  ✔ future row (0.060208ms)
  ✔ invalid timestamp (0.08375ms)
  ✔ wrong environment (0.07125ms)
  ✔ wrong project (0.077625ms)
  ✔ unexpected log level (0.075375ms)
  ✔ wrong HTTP filter (0.076542ms)
  ✔ HTTP permission failure (0.098416ms)
  ✔ network failure (0.081541ms)
  ✔ missing token sends no request (0.037458ms)
  ✔ explicit preview (0.134084ms)
  ✔ wrong preview (0.071834ms)
  ✔ invalid target (0.018167ms)
✔ checkRuntimeLogs (15.565209ms)
▶ runtime-monitor command
  ✔ a clean response (36.730042ms)
  ✔ a private error returned by the log service (23.205333ms)
  ✔ a non-OK response with a private body (32.6595ms)
  ✔ a missing token (23.423958ms)
✔ runtime-monitor command (116.142791ms)
ℹ tests 82
ℹ suites 5
ℹ pass 82
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 174.384458
$ node --test scripts/tutor-probe.test.mjs
✔ a non-empty reply passes and logs only ok and latency (58.7045ms)
✔ the probe sends the learner route: gateway, model, key and hosted limits (0.907625ms)
✔ HTTP 400 fails with probe_failed and its status only (0.78525ms)
✔ HTTP 500 is not retried fails with probe_failed and its status only (0.565917ms)
✔ 429 twice fails with probe_failed and its status only (5003.979625ms)
✔ timeout fails with probe_failed and its status only (2.239792ms)
✔ empty reply fails with probe_failed and its status only (1.846375ms)
✔ reasoning without reply text fails with probe_failed and its status only (1.722041ms)
✔ 429 then a reply passes after one retry (5007.583625ms)
✔ a production deploy without a gateway credential fails without a call (1.11025ms)
✔ only the production schedule event calls the model (1.930208ms)
✔ Vercel runs the probe once a day at 13:00 UTC (1.203125ms)
ℹ tests 12
ℹ suites 0
ℹ pass 12
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10169.742667
$ node --test evals/tutor/*.test.ts
✔ scenario names are read from the eval list output (0.591459ms)
✔ "all" runs the scenarios every ref shares; named ones must exist on every ref (0.228708ms)
✔ runs are bounded so one approval cannot buy an unbounded paid run (0.090542ms)
✔ the summary compares refs check by check and says when a route measured nothing (0.341209ms)
✔ an expired gateway token stops the run before any model call, with the fix (1.425208ms)
✔ a token that would expire during the run stops it too (0.14ms)
✔ a gateway API key is used as is, and no credential at all is named (0.069375ms)
✔ the gateway route is chosen when a gateway credential exists, unless --local (0.063667ms)
✔ a 401 or 403 from the provider stops the run; other failures do not (0.113875ms)
✔ a tiny test request stops a run whose model route cannot answer, with the reason and no key (11.798ms)
✔ a run stops on a refused credential at once, or after three first-turn route failures in a row (0.153209ms)
✔ a gateway key that answers is ready, and the report never shows it (0.552584ms)
✔ in CI an empty secret is named as the problem, never replaced by a local model (0.172958ms)
✔ a route that refuses the tiny request is not ready, with its reason (0.093709ms)
✔ the reply from #136 fails on its internal notes (1.778167ms)
✔ a present_question call written as JSON text fails on its internal notes (#164) (1.399625ms)
✔ a reply that is only a tool input written as JSON text fails on its internal notes (eval run 45984402183) (0.0665ms)
✔ two questions fail; a skill map fence and a quoted question do not count (0.856209ms)
✔ a bold or quoted question ends on its closing marks; real text after it still fails (0.095625ms)
✔ naming the right ice choice without a recorded reveal fails (eval run 45769953592) (2.532416ms)
✔ a short tag such as "Why or why not?" is part of the question before it (0.175291ms)
✔ a tutor card counts as the question, and a teaching cue needs a recorded reveal (0.103ms)
✔ a payment hint fails when a statement hands over the choice or its reason (1.395542ms)
✔ displayed choice matching is an eval check without a prompt rule (0.087833ms)
✔ choice references use displayed order for letters, positions and correctness (2.295333ms)
✔ a policy-following tutor passes every scenario (4420.816625ms)
✔ a tutor with the known bugs fails every behaviour rule and the displayed choice check (4387.116458ms)
✔ a question the text asks beside a card is not shown, so the learner sees one question (#163) (785.242042ms)
✔ choices listed in text and then boxed on a card are not shown twice (#163, eval run 46178148032) (790.02775ms)
✔ a hint written beside its mark_reveal call ends the turn there, so the learner sees one question (#163) (527.299708ms)
✔ a turn that fails at the provider records why (267.634541ms)
✔ a turn whose connection drops records the error text, with no HTTP status (6094.364416ms)
✔ a paid run needs --only, so it covers only the touched scenarios (0.586958ms)
✔ the scope counts conversations and the most learner turns (0.090625ms)
✔ on a Mac the eval runs under caffeinate with the same --only and --runs (0.348167ms)
✔ on battery the scope says to plug in (0.579375ms)
✔ without caffeinate it runs node directly and says to keep the machine awake (0.118625ms)
✔ the workflow inputs are separate arguments, bounded and checked before anything starts (0.697333ms)
✔ a ref must be on GitHub, and the check says what to do when it cannot tell (0.681041ms)
✔ a branch only behind a GitHub commit it never fetched runs; unpublished local commits are refused (416.8895ms)
✔ no workflow expression is pasted into shell text; inputs arrive as environment variables (0.736541ms)
✔ the model key reaches only the doctor and the eval steps, never an install (0.448375ms)
✔ every action is pinned to a commit, the job waits for the tutor-eval environment, and runs are one at a time (0.336209ms)
ℹ tests 43
ℹ suites 0
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17451.007333
$ node --test src/inference/*.test.ts src/learning/*.test.ts src/server/durable/*.test.ts scripts/durable-storage.test.mjs scripts/durable-engine.test.mjs scripts/durable-reconnect.test.mjs scripts/feedback-agent.test.mjs
✔ another instance reads live reasoning, rejects a competing turn, and ownership closes after settlement (260.593542ms)
✔ a follower opened before the conversation exists matches a fresh snapshot at every step of a turn (186.124ms)
✔ cross-instance cancellation persists and does not abort the next admission (282.731542ms)
✔ a late Cancel for a settled reply leaves the next reply from another tab running (551.118417ms)
✔ an execution slice leaves accepted work pending, releases ownership, and a later request recovers it (242.351792ms)
✔ native retry monitoring: transient failure recovers (2044.858125ms)
✔ native retry monitoring: exhausted retries settle once (6039.567833ms)
✔ SIGKILL recovery logs once (2224.661833ms)
✔ SIGKILL recovery logs once and still reports a later provider retry (6240.677458ms)
✔ reasoning that a provider sends in <think> tags (a closed block) never shows as reply text (52.166833ms)
✔ reasoning that a provider sends in <think> tags (an unbalanced block) never shows as reply text (53.190084ms)
✔ reasoning that a provider sends in <think> tags (an unclosed block) never shows as reply text (57.805333ms)
✔ a literal "(no text)" reply, written after a mark check, never shows (52.057625ms)
✔ a card written as JSON text is retried as a real card and never shows as text (#164) (75.007709ms)
✔ a mark written as JSON text is retried as a real mark and never shows as text (95.54225ms)
✔ pressing Hint preserves the origin for the tutor and saved history (96.464375ms)
✔ typing Hint preserves the origin for the tutor and saved history (86.733541ms)
✔ pressing I don't know preserves the origin for the tutor and saved history (85.919125ms)
✔ typing I don't know preserves the origin for the tutor and saved history (90.702625ms)
✔ a submitted card answer keeps its choice and reasoning as separate fields through a restart (#259) (143.529917ms)
✔ a completed Hint stays labelled if the tutor returns without marking it (#65) (74.834833ms)
✔ a hint after I don't know keeps the original card answerable (107.053958ms)
✔ Try once more after I don't know brings back the original card (#268) (155.327333ms)
✔ a reported Hint inside a typed sentence does not record a help request (58.546583ms)
✔ invalid and stale card actions cannot start a tutor turn (88.024875ms)
✔ a recovered Hint gives the tutor its recorded action after the original worker stops (81.800417ms)
✔ after a canceled Hint, retrying the tap keeps its own origin (165.4855ms)
✔ after a canceled Hint, sending the same words alone keeps its own origin (175.407167ms)
✔ a marked Hint keeps the payment card answerable after reload with a clue followed by two questions (110.4605ms)
✔ a marked Hint keeps the payment card answerable after reload with a single guiding question (105.449167ms)
✔ a marked Hint keeps the payment card answerable after reload with two questions followed by a statement (107.846625ms)
✔ after repeated Hints the tutor receives the same question and shortcuts as the learner who types B (110.279833ms)
✔ steering after a Hint repeats the same card: the learner and tutor receive the intended card order (137.396334ms)
✔ steering after a Hint follows an empty clue: the learner and tutor receive the intended card order (110.310791ms)
✔ steering after a Hint retries an interrupted request: the learner and tutor receive the intended card order (255.312209ms)
✔ steering after a Hint changes the question: the learner and tutor receive the intended card order (135.635625ms)
✔ steering after a Hint changes the reasoning field: the learner and tutor receive the intended card order (131.817791ms)
✔ steering after a Hint follows a turn without a card: the learner and tutor receive the intended card order (159.390417ms)
✔ steering after a Hint asks for a smaller step: the learner and tutor receive the intended card order (136.717625ms)
✔ reopening a historically shuffled Hint preserves what B meant for both learner and tutor (115.632041ms)
✔ reopening old help with source card = false preserves recorded assistance without asserting a tap (106.37ms)
✔ reopening old help with source card = true preserves recorded assistance without asserting a tap (106.26575ms)
✔ a reveal after the learner asks for the answer is recorded as requested, even when the tutor omits it (#133) (72.578833ms)
✔ a failure log line names hashed session, submission, model and provider status, never the conversation id (1.487209ms)
✔ a turn log line names route, hashed session, model, latency and status, never the conversation id (0.229333ms)
✔ the same words right after a completed turn are counted as a repeated send, and nothing else is (709.008833ms)
✔ a reply survives the server ending the events stream at its time cap mid-turn (1491.803458ms)
✔ a reply survives the network dropping the events connection mid-reply, as the UI coordinator sees it (454.116166ms)
✔ an uninterrupted turn needs one events connection, and a connection after settlement returns at once (210.668958ms)
✔ a Neon pooled URL uses only its matching direct endpoint for execution ownership (2.825583ms)
✔ Postgres storage connects on first use and retries after a failed start (27.660417ms)
✔ sqlite: reserves ID 1 for the immutable root conversation (4.148459ms)
✔ sqlite: receives a durable commit once before resolving, and never a refused one (3.118875ms)
✔ sqlite: commits mixed table writes atomically and rolls all of them back on failure (3.822458ms)
✔ sqlite: detaches retained writes and every returned record (2.930375ms)
✔ sqlite: detaches prototype-like JSON keys without changing object prototypes (2.470958ms)
✔ sqlite: indexes entries committed out of ID order (2.904ms)
✔ sqlite: continues an entry cursor below its last item after a newer commit (3.085334ms)
✔ sqlite: paginates conversations by opaque cursor in ascending ID order (2.404792ms)
✔ sqlite: filters and pages conversations by durable owner edges (2.694708ms)
✔ sqlite: scans deep fork history newest-first through every ancestor cap (4.408833ms)
✔ sqlite: scans tables in either ID order and continues a cursor in its order (5.4695ms)
✔ sqlite: replaces complete task records and pages filtered task scans (2.976959ms)
✔ sqlite: stores owners and scans waiting and completing tasks by status (2.727125ms)
✔ sqlite: stores and scans sleeping tasks by status (2.281209ms)
✔ sqlite: indexes request IDs per conversation and replaces complete submission records (2.847167ms)
✔ sqlite: stores passive write submissions without input-only lifecycle states (2.426209ms)
✔ sqlite: stores continue submissions, which have no entry and are never queued (2.831583ms)
✔ sqlite: reconstructs rewindable documents and preserves half-open incarnations (3.382209ms)
✔ sqlite: streams long document tails across root replacement deltas (10.792ms)
✔ sqlite: copies stored document bases independently and rejects ambiguous sources (4.427334ms)
✔ sqlite: uses bases for version transitions and rejects historical reads of current-only documents (2.523084ms)
✔ sqlite: indexes logical addresses and exact-scope scans independently (3.319292ms)
✔ sqlite: keeps document lifecycle failures atomic and gives create-plus-retire an empty lifetime (3.026417ms)
✔ sqlite: refuses a creation and a change of one document in one commit, in either order (2.829167ms)
✔ sqlite: rolls back record tables and secondary indexes when a document command fails (3.286ms)
✔ sqlite: keeps indexed string identities lossless (3.383375ms)
✔ sqlite: keeps one global record ID namespace and rejects exhausted ID minting (3.074833ms)
✔ sqlite: commits batches in order, each with its seq, checked against the earlier ones (3.768792ms)
✔ sqlite: stores the batches before the first one refused, and none after it (2.571ms)
✔ sqlite: refuses a later batch its own malformed actions fail, keeping the batches before it (2.651875ms)
✔ sqlite: resolves a batched copy against the state the earlier batches left (3.569542ms)
✔ sqlite: rejects every operation after close (1.815875ms)
✔ sqlite: another manager reads committed progress without taking execution ownership (2.785541ms)
✔ sqlite: a refreshed reader applies only later commits and refuses a gap (3.288875ms)
✔ sqlite: ownership is released on close and unused IDs remain reserved (3.287709ms)
✔ tutor sends one approved draft with the right account on its Modem connection (435.856292ms)
▶ sendAgentFeedback
  ✔ a receipt in a text response (0.672167ms)
  ✔ Modem declines the report (0.207875ms)
  ✔ the reply has no receipt (0.177292ms)
  ✔ the connection drops after submission (0.180583ms)
  ✔ Modem is unavailable before submission (0.0705ms)
✔ sendAgentFeedback (1.53975ms)
▶ operatorStatus
  ✔ a local operator (7.130291ms)
  ✔ a gateway operator (0.112916ms)
  ✔ an unconfigured operator (0.068583ms)
✔ operatorStatus (7.833125ms)
▶ selection
  ✔ the current operator (0.105291ms)
  ✔ an unconfigured operator (0.247542ms)
✔ selection (0.460042ms)
▶ resolveModel
  ✔ a conversation owned by guest (0.196083ms)
  ✔ a conversation owned by registered (0.087625ms)
  ✔ a conversation owned by alias (0.052083ms)
  ✔ a conversation without a learner (0.107459ms)
  ✔ a saved openai/gpt-5-nano selection (0.129083ms)
  ✔ a saved openai/gpt-5-mini selection (0.059708ms)
  ✔ a saved openrouter/openai/gpt-5 selection (0.048125ms)
  ✔ a saved jon-local/old-model selection (0.062959ms)
  ✔ a saved selection when the provider is unconfigured (0.078583ms)
  ✔ new settings between two generations (0.077916ms)
✔ resolveModel (1.1435ms)
✔ a card Hint keeps a lone guiding question, drops questions after a clue, and removes the card prompt (0.923583ms)
✔ an introduction to the exact card prompt goes with the repeated prompt (0.897875ms)
✔ punctuation inside a clue remains intact (0.140083ms)
✔ the recorded payment Hint keeps both clue sentences with their original punctuation (0.080167ms)
✔ the card is the one question beside a hint, and the hint label is not repeated (0.0775ms)
▶ cardHelpReveal
  ✔ hint on a question with context (2.180417ms)
  ✔ hint without a question target (0.127167ms)
  ✔ unknown on a question with context (0.058542ms)
  ✔ unknown without a question target (0.044625ms)
✔ cardHelpReveal (2.912833ms)
✔ the words in an unmarked card answer never prove the help button was pressed (0.603584ms)
✔ a card cannot offer a choice that reads the same as its help buttons (#65) (0.418667ms)
▶ markRevealRetryReason
  ✔ the learner selects hint on a card (0.196ms)
  ✔ the learner selects unknown on a card (0.063042ms)
  ✔ the learner says “Just tell me” (0.074875ms)
  ✔ the learner says “can I get a hint?” (0.065417ms)
  ✔ the learner says “I don't know where to start” (0.06ms)
  ✔ the learner says “idk” (0.037709ms)
  ✔ the learner says “I'm stuck” (0.031125ms)
  ✔ the learner says “Which one was right? Was it the top one?” (0.040375ms)
  ✔ the learner says “What's the correct answer?” (0.02775ms)
  ✔ the tutor says “Here's a hint: compare with the middle.” (0.0975ms)
  ✔ the tutor says “The answer is the left half.” (0.068666ms)
  ✔ a reply that is only the mark_reveal input as text (0.054916ms)
  ✔ the mark_reveal input as text beside the reveal it marks (0.053833ms)
  ✔ JSON in a lesson that is not a mark_reveal input (0.046166ms)
  ✔ an ordinary card answer (0.0355ms)
  ✔ an ordinary exchange (0.033333ms)
  ✔ a mark already recorded (0.045583ms)
  ✔ a correction already requested (0.033209ms)
✔ markRevealRetryReason (1.402375ms)
✔ a reply to "Try once more" is checked, so an unmarked explanation cannot slip past the declined card (0.068125ms)
✔ a request for the answer counts anywhere in the learner's own words, including a first question (#133) (0.380083ms)
✔ the teaching policy is the vendored socratic-tutor skill followed by Socratink bindings (0.69925ms)
✔ only an explicit answer request in the learner own last message bypasses consent (0.612958ms)
✔ the tutor keeps tool names and bookkeeping out of learner text (0.051042ms)
✔ a question ends the turn with the validated card and its displayed order (5.992291ms)
✔ a question with only one choice fails validation (0.261541ms)
✔ a hint records the target and lets the turn continue (0.084291ms)
✔ an unknown assistance kind fails validation (0.071125ms)
✔ the available learning tools are present_question and mark_reveal (0.142125ms)
✔ an unknown learning tool fails with its name (0.08375ms)
✔ the shared correction policy permits only one extra attempt (0.80675ms)
✔ every tool parameter is a plain typed JSON schema that strict providers accept (0.265792ms)
✔ every behaviour rule the tutor eval checks quotes a sentence of the system prompt (0.685042ms)
✔ a GET reads the private history snapshot without submitting work (11.942666ms)
✔ a send with no model provider is refused before admission, with a reason the browser can show (1.067958ms)
✔ an admitted send answers with only its submission id (0.648291ms)
✔ Cancel stops only the submission it names (1.438583ms)
✔ a settled conversation sends one reset with every reply, then ends (9.986417ms)
✔ a pending reply streams from its start after the reset, then settles and ends (4.810667ms)
✔ a long pending turn gets heartbeats and ends at the time cap (62.016959ms)
✔ a failed poll errors the stream and still closes the follower (2.142417ms)
✔ aborting the request during a failed read still closes the stream (0.362791ms)
✔ a dropped client stops the snapshot loop (31.87075ms)
✔ the bridge serves events as an uncached event stream (1.83225ms)
✔ the hosted tutor sends explicit disabled reasoning and keeps its fallback models (48.8765ms)
✔ a reply from the requested hosted model is labelled with it (the gateway sends no route header) (1.235458ms)
✔ operator transport preserves keys, limits, live route headers and persisted response metadata (25.033083ms)
✔ reflected credentials are removed from live failures, route headers and reopened native records without changing retries (39.136666ms)
ℹ tests 165
ℹ suites 6
ℹ pass 165
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 22663.060666
$ node scripts/unlisted-tests.mjs
Unlisted tests: .claude/skills/verify-socratink/production-deployment.test.mjs .claude/skills/verify-socratink/production-reply.test.mjs scripts/landing-match.test.mjs scripts/monitor-failure-totals.test.mjs scripts/questionnaire-edge.test.mjs scripts/runtime-monitor-failures.test.mjs scripts/runtime-monitor-reasons.test.mjs scripts/tall-screen-layout.test.mjs scripts/unlisted-tests.test.mjs scripts/vite-test-server.test.mjs
✔ the production commit and URL come from the same successful Vercel deployment (0.540958ms)
✔ an earlier successful status cannot verify a pending production deployment (0.410333ms)
✔ a deployment without a URL cannot verify production (0.106792ms)
✔ the production check waits for the reply to the submitted card answer (666.385042ms)
✔ 390px: the wordmark sits on the landing page's header edge (678.863708ms)
✔ 1000px: the wordmark sits on the landing page's header edge (417.125166ms)
✔ 1440px: the wordmark sits on the landing page's header edge (404.193833ms)
✔ Send uses the accent fill (399.528834ms)
✔ the starters are the three stems, and Feedback has a serif heading (483.715792ms)
✔ the monitor line and its step start are read only from the production job, even when gh names the step UNKNOWN STEP (1.200459ms)
✔ totals keep the largest count per bucket and add up only whole buckets inside the range (0.182167ms)
✔ a run every 15 minutes reads every bucket, and a gap of 35 minutes or more is named (0.128916ms)
✔ a bucket counts as read only between the latest possible read start and the step start (0.068875ms)
✔ a run whose runtime read failed or was incomplete reads no bucket, so its gap is named (0.101125ms)
✔ runs are listed one day at a time through gh, and a run with no monitor line is counted as missing (0.175042ms)
✔ a day that lists the gh maximum of 1,000 runs stops the totals (0.239417ms)
✔ 375 × 667 WebKit: the scanner question shows overflow without dimming or changing the answer (6074.6615ms)
✔ the monitor names only the app failure categories (0.447375ms)
✔ a lost History write fails the run, and a repeated send is named without failing it (7.866791ms)
✔ repeated sends alone leave the run passing (0.25325ms)
✔ a later run reports the same finished bucket with the same count, so a total takes one value per bucket (0.743792ms)
✔ a bucket that began before the read window is not named, but a History failure in it still fails the run (0.252667ms)
✔ a log service prefix before the JSON line does not hide the category (0.182833ms)
✔ an unknown category, private text or a plain error line fails the run but is never named (0.180875ms)
✔ the command prints the named categories (33.638042ms)
✔ names both sources when the token is missing (0.740083ms)
✔ names a rejected runtime request (6.978708ms)
✔ names a non-OK response from the requests read (0.338375ms)
✔ names a runtime body processing error (0.387375ms)
✔ names invalid JSON from the requests read (0.58525ms)
✔ names a runtime record validation error (0.272042ms)
✔ names different steps for two failures in read order (0.219291ms)
✔ distinguishes a log-service 503 from a logged 503 (0.191459ms)
✔ does not give a read failure reason for missing rows (0.161375ms)
✔ does not give a read failure reason for an oversized body (1.105917ms)
✔ does not read logs or give a read failure reason for an invalid preview (0.097583ms)
✔ does not give a read failure reason for clean reads (0.131042ms)
✔ the reason assertion rejects the counts-only baseline (0.780958ms)
✔ 1920x1000: Home sits in the upper part of the screen (696.94825ms)
✔ 756x900: Home sits in the upper part of the screen (420.833084ms)
✔ 390x844: Home sits in the upper part of the screen (409.904625ms)
✔ 1920x1000: a short current step rests on the writing field (411.788875ms)
✔ 756x900: a short current step rests on the writing field (408.791584ms)
✔ 390x844: a short current step rests on the writing field (416.459791ms)
✔ 756x900: after a long reply the start of the step is in view, clear of the fade (536.254625ms)
✔ a test the gate does not reach runs, and tests check already runs are left to their scripts (155.01125ms)
✔ a failing unlisted test fails the gate (114.681125ms)
✔ a plain listen fails when another process takes the picked port (60.701792ms)
✔ listenOnFreePort picks another port when the first is taken (217.994042ms)
ℹ tests 49
ℹ suites 0
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15128.3215
$ vite build && vite build --config vite.config.ui.ts && node scripts/preview-probe.mjs
vite v8.2.1 building ssr environment for production...
[2Ktransforming...✓ 60 modules transformed.
rendering chunks...
computing gzip size...
dist/app.mjs                         0.09 kB │ gzip:  0.09 kB
dist/server.mjs                      0.65 kB │ gzip:  0.41 kB │ map:   1.04 kB
dist/tutor-probe.mjs                 3.20 kB │ gzip:  1.44 kB │ map:   5.13 kB
dist/chunks/provider-CUhNyVFV.mjs   16.33 kB │ gzip:  5.12 kB │ map:  32.08 kB
dist/chunks/app-DaLOr7rV.mjs       147.29 kB │ gzip: 41.31 kB │ map: 283.00 kB

✓ built in 18ms
vite v8.2.1 building client environment for production...
[2Ktransforming...1:47:43 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✓ 2322 modules transformed.
rendering chunks...
computing gzip size...
dist/client/404.html                                   2.71 kB │ gzip:  1.07 kB
dist/client/login.html                                 3.73 kB │ gzip:  1.34 kB
dist/client/assets/brand-wordmark-Df9HARvW.png         8.21 kB
dist/client/licenses/ui.txt                           11.06 kB │ gzip:  2.40 kB
dist/client/index.html                                12.36 kB │ gzip:  3.16 kB
dist/client/assets/inter-C2S99t-D.woff2               48.44 kB
dist/client/assets/newsreader-CCVVNp6i.woff2          58.08 kB
dist/client/assets/newsreader-italic-Bxi8ein9.woff2   64.52 kB
dist/client/licenses/dependencies.txt                 65.90 kB │ gzip:  7.05 kB
dist/client/assets/buttons-dvspUd6t.css                6.59 kB │ gzip:  1.28 kB
dist/client/assets/notFound-DJ8rj3XD.css              45.07 kB │ gzip:  9.00 kB
dist/client/assets/login-paXXdE9c.css                 46.49 kB │ gzip:  9.26 kB
dist/client/assets/main-QMjRv3T4.css                  78.49 kB │ gzip: 15.14 kB
dist/client/assets/login-DkQwZzD_.js                   3.59 kB │ gzip:  1.60 kB
dist/client/assets/main-Dr3deSzj.js                  215.56 kB │ gzip: 69.80 kB
dist/client/assets/buttons-Cho6Hpvu.js               257.31 kB │ gzip: 80.90 kB

✓ built in 415ms
$ node --test scripts/preview-probe.test.mjs
✔ a production or local build calls no model (42.534292ms)
✔ a preview build passes on a real reply (75.722125ms)
✔ a preview build fails on a provider error and logs the status only (69.206125ms)
✔ a preview build without a model key fails without a call (37.550416ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 257.669625
$ node --test scripts/static-routing.test.mjs scripts/health.test.mjs
✔ /healthz fails while the operator model is unconfigured, so the monitor alerts before a learner does (9.43975ms)
✔ the client ships the notices for its components, fonts, and bundled dependencies (1.661875ms)
✔ the hosted /login alias reaches the login document (0.289125ms)
✔ the hosted /login/ alias reaches the login document (0.033375ms)
✔ the login document is the final destination (0.046292ms)
✔ Vercel keeps API ownership and native filesystem/404 handling (0.053625ms)
✔ production build ships branded recovery and existing static entries (1.216333ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 84.997291
$ node --test scripts/feedback-message.test.mjs scripts/feedback-route.test.mjs
▶ validFeedbackMessage
  ✔ an empty message (0.237541ms)
  ✔ one character (0.039041ms)
  ✔ one character below the limit (0.060875ms)
  ✔ 4,096 Unicode code points (0.410709ms)
  ✔ one character above the limit (0.058083ms)
✔ validFeedbackMessage (1.24475ms)
▶ POST /api/feedback
  ✔ 202: a signed-in learner submits a named report (7.575041ms)
  ✔ 202: a signed-in learner leaves the optional name blank (17.04975ms)
  ✔ 401: a guest sends feedback through the signed-in route (3.745125ms)
  ✔ 415: the request uses the wrong content type (1.751584ms)
  ✔ 400: invalid JSON (2.546125ms)
  ✔ 400: a missing submission ID (1.807417ms)
  ✔ 400: a submission ID in the wrong format (1.902583ms)
  ✔ 400: a blank message (1.753792ms)
  ✔ 400: a name longer than 256 characters (1.841125ms)
  ✔ 400: Modem rejects the report (4.353ms)
  ✔ 409: Modem reports a duplicate (3.906208ms)
  ✔ 429: Modem sets a retry interval (4.097959ms)
  ✔ 502: Modem is unavailable (3.915042ms)
  ✔ 502: Modem accepts the report without a receipt ID (3.985708ms)
  ✔ 502: the connection to Modem closes without a response (5.024292ms)
  ▶ without a feedback token
    ✔ 404: the feedback token is unset (1.116375ms)
  ✔ without a feedback token (151.198ms)
✔ POST /api/feedback (352.643083ms)
ℹ tests 21
ℹ suites 3
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 415.553667

# checklist item tables
$ ["bash", "-c", "out=$(DURABLE_TEST_POSTGRES=1 node --test --test-reporter=tap --test-name-pattern '\\[tables\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 2
# fail 0

# checklist item append-only
$ ["bash", "-c", "! git grep -nIiE '(UPDATE|DELETE[[:space:]]+FROM)[[:space:]]+socratink_checks' -- src api && out=$(node --test --test-reporter=tap --test-name-pattern '\\[append-only\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 1
# fail 0

# checklist item draw-map-rejects
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[draw-map\\]' scripts/skill-map.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 12
# fail 0

# checklist item redraw
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[redraw\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 1
# fail 0

# checklist item record-check
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[record-check\\]' scripts/skill-map.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 9
# fail 0

# checklist item derived-table
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[derived\\]' scripts/skill-map.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 16
# fail 0

# checklist item level-evidence
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[level\\]' scripts/skill-map.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 9
# fail 0

# checklist item early
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[early\\]' scripts/skill-map.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 2
# fail 0

# checklist item replay
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[replay\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 1
# fail 0

# checklist item server-stamps
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[stamps\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 2
# fail 0

# checklist item guest-alias
$ ["bash", "-c", "out=$(node --test --test-reporter=tap --test-name-pattern '\\[alias\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 1
# fail 0

# checklist item no-logs
$ ["bash", "-c", "! grep -nE 'console\\.|reportFailure|logTurn' src/learning/skill-map.ts src/learning/skill-map-tools.ts src/server/skill-map-store.ts && out=$(node --test --test-reporter=tap --test-name-pattern '\\[logs\\]' scripts/skill-map-store.test.mjs) || { echo \"$out\"; exit 1; }; echo \"$out\" | grep -E '^# (pass|fail) '; echo \"$out\" | grep -qE '^# pass [1-9]'"]
# pass 1
# fail 0

# checklist item tutor-unchanged
$ ["bash", "-c", "git diff --quiet 5075363f5aa80b4ffc2b36b7f90daaccf720cd4f -- src/learning/tools.ts src/learning/chat-policy.ts src/learning/socratic-tutor.ts src/learning/behaviour-rules.ts src/learning/present-question.ts src/reveal.ts src/questionnaire.ts evals && ! git grep -nE 'skill-map' -- src/server src/inference src/ui src/learning/tools.ts ':!src/server/skill-map-store.ts'"]

# checklist item pnpm-check
$ ["pnpm", "check"]
Already up to date
Done in 113ms using pnpm v11.1.1
$ pnpm check:file-size && pnpm check:structure && pnpm check:unused && pnpm check:types && pnpm test:chat-model && pnpm test:model-route && pnpm test:database-config && pnpm test:session && pnpm test:session-client && pnpm test:sign-in && pnpm test:auth-db && pnpm test:conversation-index && pnpm test:skill-map && pnpm test:guest-turns && pnpm test:oauth && pnpm test:questionnaire && pnpm test:present-question && pnpm test:reveal && pnpm test:reveal-ui && pnpm test:history && pnpm test:ask-before-reveal && pnpm test:conversation && pnpm test:chat-turns && pnpm test:live-reply && pnpm test:learner-text && pnpm test:sound-cues && pnpm test:menu && pnpm test:cross-tab && pnpm test:tool-card && pnpm test:thinking && pnpm test:chat-markdown && pnpm test:dictation && pnpm test:composer && pnpm test:steering && pnpm test:client-id && pnpm test:runtime-monitor && pnpm test:tutor-probe && pnpm test:tutor-eval && pnpm test:durable && pnpm test:unlisted && pnpm build && pnpm test:preview-probe && pnpm test:static-routing && pnpm test:feedback
$ node --test scripts/check-file-size.test.mjs && node scripts/check-file-size.mjs
▶ check-file-size command
  ✔ accepts source at or below the limit and ignores generated output (57.779542ms)
  ✔ reports oversized tracked and untracked source, including a last line without a newline (54.85475ms)
✔ check-file-size command (113.11525ms)
ℹ tests 2
ℹ suites 1
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 145.651542
File size check: 284 files within 1000 lines.
$ node --test scripts/check-structure.test.mjs && node scripts/check-structure.mjs
✔ postgres-setup-retries fails on the code behind #78 and #80 and names the fix (0.550625ms)
✔ postgres-setup-retries passes setup through setupOnce, SQLite-only stores and tests (0.497625ms)
✔ learner-text-owner fails on each past leak fix written outside the owner and names the fix (0.190208ms)
✔ learner-text-owner passes the owner, prompts that say "no text", and tests (0.05275ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 33.202625
Structure check: 2 rule(s) hold across 122 files.
$ knip --no-progress
$ tsc --noEmit
$ node scripts/chat-model.test.mjs
▶ resolveChatModel
  ✔ local defaults (0.455541ms)
  ✔ blank local settings (0.041083ms)
  ✔ production outside Vercel (0.029166ms)
  ✔ local settings with surrounding spaces (0.034ms)
  ✔ a local operator using a gateway URL (0.039417ms)
  ✔ a gateway key on Vercel (0.03375ms)
  ✔ a Vercel identity token (0.025833ms)
  ✔ a gateway key alongside local and identity credentials (0.255875ms)
  ✔ no hosted credential (0.045042ms)
  ✔ a local credential alone on Vercel (0.052042ms)
✔ resolveChatModel (1.442625ms)
ℹ tests 10
ℹ suites 1
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3.536334
$ node --test scripts/model-route.test.mjs
▶ routingFromHeaders
  ✔ provider Headers with a fallback trail (0.556833ms)
  ✔ a mixed-case header in a plain object (0.04475ms)
  ✔ empty Headers (0.043541ms)
  ✔ a blank model name (0.039458ms)
  ✔ a model name with surrounding whitespace (0.03675ms)
  ✔ a percent-encoded model name (0.036208ms)
  ✔ a model name with a malformed escape (0.036459ms)
  ✔ a fallback-count header without a routed model (0.058917ms)
✔ routingFromHeaders (1.284334ms)
▶ parseFallbackAttempts
  ✔ an absent count (0.137208ms)
  ✔ zero (0.062916ms)
  ✔ one with surrounding whitespace (0.026416ms)
  ✔ a blank count (0.025375ms)
  ✔ a word (0.017833ms)
  ✔ a fractional count (0.01825ms)
  ✔ a negative count (0.01725ms)
  ✔ scientific notation (0.019958ms)
  ✔ a count with units (0.014041ms)
  ✔ one below the largest safe count (0.01875ms)
  ✔ the largest safe count (0.015792ms)
  ✔ the first unsafe count (0.024958ms)
  ✔ a twenty-digit count (0.011042ms)
✔ parseFallbackAttempts (0.565792ms)
▶ modelRouteFromMetadata
  ✔ absent metadata (0.07725ms)
  ✔ an array (0.0205ms)
  ✔ an empty record (0.025791ms)
  ✔ a requested model without a routed model (0.016625ms)
  ✔ a blank routed model (0.011958ms)
  ✔ a numeric model name (0.011333ms)
  ✔ a flat route with surrounding whitespace (0.01875ms)
  ✔ a nested route with a fallback (0.018958ms)
  ✔ conflicting nested and flat routes (0.013833ms)
  ✔ a non-record nested value (0.012583ms)
  ✔ a positive fractional count (0.0145ms)
  ✔ a zero fallback count (0.018375ms)
  ✔ a negative fallback count (0.013042ms)
  ✔ a fallback count below one (0.011834ms)
  ✔ a NaN fallback count (0.018917ms)
  ✔ an infinite fallback count (0.012625ms)
  ✔ a fallback count saved as text (0.015916ms)
✔ modelRouteFromMetadata (0.46625ms)
▶ modelRouteLabel
  ✔ an absent route (0.031667ms)
  ✔ a model with no fallbacks (0.041583ms)
  ✔ a model with one fallback (0.025833ms)
✔ modelRouteLabel (0.433208ms)
▶ modelRouteMetadata
  ✔ stores the route and its positive fallback count (0.04275ms)
  ✔ omits a zero count (0.017916ms)
✔ modelRouteMetadata (0.09025ms)
ℹ tests 43
ℹ suites 5
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 60.648167
$ node --test scripts/database-config.test.mjs
▶ resolveDatabaseTarget
  ✔ a local process without a database URL (0.467125ms)
  ✔ a blank local database URL (0.04175ms)
  ✔ a configured Postgres database (0.068ms)
  ✔ a database URL with surrounding whitespace (0.046792ms)
  ✔ a configured production database (0.031375ms)
  ✔ a configured Vercel database (0.026041ms)
  ✔ a database URL that already names verify-full (0.061084ms)
  ✔ a database URL that opts into libpq semantics (0.075209ms)
  ✔ names verify-full for sslmode=prefer, which pg already treats as verify-full (0.141583ms)
  ✔ names verify-full for sslmode=require, which pg already treats as verify-full (0.078ms)
  ✔ names verify-full for sslmode=verify-ca, which pg already treats as verify-full (0.04475ms)
  ✔ production without a database URL (0.166125ms)
  ✔ Vercel without a database URL (0.027ms)
  ✔ a blank hosted database URL (0.029791ms)
✔ resolveDatabaseTarget (2.065916ms)
ℹ tests 14
ℹ suites 1
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 48.39675
$ node --test scripts/session.test.mjs
✔ fails closed in production or Vercel when SESSION_SECRET is missing (0.401334ms)
✔ uses SESSION_SECRET when configured and a local secret otherwise (0.052667ms)
✔ conversation ids are userId:nonce and reject foreign prefixes (0.090708ms)
✔ conversation ids honor aliases and ignore malformed alias entries (0.051292ms)
✔ rate limiter uses the injected clock and counter (0.064417ms)
✔ chat routes reject a foreign conversation id with 403 (12.813708ms)
✔ chat routes rate-limit a session with a fake clock (1.41925ms)
✔ signed session cookie is HttpOnly and named socratink-session (0.531334ms)
✔ session cookie payload is a versioned userId plus random nonce (0.13475ms)
✔ minted guest cookie carries a guest payload and reuses the session id (0.68925ms)
✔ privilege change kills the previous cookie bytes and keeps the owned id (2.104417ms)
✔ signed and Chat admission each consume exactly one shared allowance (0.774541ms)
✔ secure cookies follow only the hosted security environment (0.055208ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 81.488459
$ node --test scripts/session-client.test.mjs
✔ loadAuthProviders returns server flags and fails closed without providers (8.837791ms)
✔ readOrCreateSession mints a guest session when none exists (0.564541ms)
✔ loginErrorCopy explains known OAuth failures and ignores unknown codes (0.049ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57.600375
$ node --test scripts/sign-in-return.test.mjs scripts/login-provider-focus.test.mjs
✔ chromium light forced-colors=none: keyboard mark transfers and pointer clears it (3853.428334ms)
✔ chromium light forced-colors=active: keyboard mark transfers and pointer clears it (3481.233333ms)
✔ chromium dark forced-colors=none: keyboard mark transfers and pointer clears it (3479.342583ms)
✔ chromium dark forced-colors=active: keyboard mark transfers and pointer clears it (3583.238208ms)
✔ chromium: fresh pointer visits and Enter preserve provider destinations (6416.044583ms)
✔ chromium: a single enabled provider keeps a keyboard mark (609.363625ms)
✔ chromium: the same pixel assertion rejects the frozen no-mark baseline (336.839084ms)
✔ webkit light forced-colors=none: keyboard mark transfers and pointer clears it (3196.724167ms)
✔ webkit light forced-colors=active: keyboard mark transfers and pointer clears it (3075.118417ms)
✔ webkit dark forced-colors=none: keyboard mark transfers and pointer clears it (3078.773625ms)
✔ webkit dark forced-colors=active: keyboard mark transfers and pointer clears it (3068.101958ms)
✔ webkit: fresh pointer visits and Enter preserve provider destinations (6885.985542ms)
✔ webkit: a single enabled provider keeps a keyboard mark (784.950666ms)
✔ webkit: the same pixel assertion rejects the frozen no-mark baseline (311.217375ms)
1:47:53 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ guest return preserves saved conversation and session at 390px (1118.047625ms)
✔ guest return preserves saved conversation and session at 1280px (466.065875ms)
✔ a completed sign-in returns the unsent message once (628.896167ms)
✔ sign-in controls fit phone and desktop with enlarged text in both themes (855.461541ms)
✔ provider availability and OAuth start destinations stay unchanged (424.165875ms)
✔ 404 keeps destinations and uses Sign in, including without JavaScript (70.787416ms)
✔ known OAuth errors keep actionable feedback and unknown codes stay quiet (222.148291ms)
✔ original page rejects the reason, guest return and provider-label assertions independently (442.757833ms)
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 42372.847833
$ node --test scripts/auth-db.test.mjs
▶ resolveAuthConfig
  ✔ no providers (0.374959ms)
  ✔ a Google ID without a secret (0.041125ms)
  ✔ a GitHub secret without an ID (0.03025ms)
  ✔ a blank provider ID (0.0285ms)
  ✔ Google only (0.194458ms)
  ✔ GitHub with a custom redirect (0.052833ms)
  ✔ both providers (0.032375ms)
  ✔ spaces around the credentials (0.037625ms)
  ✔ a redirect with a trailing slash (0.052167ms)
  ✔ the hosted redirect on Vercel (0.054875ms)
  ✔ a local redirect to app.socratink.ai (0.171541ms)
  ✔ a local redirect to www.socratink.ai (0.177834ms)
  ✔ a local redirect to socratink.ai (0.03525ms)
✔ resolveAuthConfig (1.802125ms)
▶ resolveAuthStoreTarget
  ✔ a configured Postgres store (0.088208ms)
  ✔ the local auth database (0.026834ms)
  ✔ a missing hosted database (0.03ms)
✔ resolveAuthStoreTarget (0.195833ms)
▶ SQLite AuthDb
  ▶ users
    ✔ reads a user by ID (2.465958ms)
    ✔ reads a user by email (1.310167ms)
    ✔ returns no user for an unknown ID (1.051125ms)
    ✔ returns no user for an unknown email (0.923375ms)
  ✔ users (5.863417ms)
  ▶ OAuth accounts
    ✔ stores an account with an email (1.504416ms)
    ✔ stores an account without an email (1.300583ms)
    ✔ uses both provider and subject to find an account (1.198334ms)
    ✔ updates an existing account with its new user and email (1.762125ms)
  ✔ OAuth accounts (5.849541ms)
  ▶ aliases
    ✔ lists only the aliases for the requested user (1.950292ms)
    ✔ looks up the owner of each guest alias (1.627459ms)
    ✔ alias lookups ignore a stored link whose source is a registered user (1.747875ms)
    ✔ lists no aliases for an unknown user (0.76275ms)
    ✔ returns no owner for an unknown guest (0.726875ms)
    ✔ moves an existing alias to its new owner (1.592334ms)
  ✔ aliases (8.49925ms)
✔ SQLite AuthDb (26.218458ms)
✔ postgres auth store retries its table setup after a failed first attempt (0.205083ms)
ℹ tests 31
ℹ suites 6
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 94.65425
$ node --test scripts/conversation-index.test.mjs
✔ sqlite: the first admitted message names the conversation; later ones mark it used (1.418333ms)
✔ sqlite: lists only the given owners, newest first, and at most the limit (0.654041ms)
✔ sqlite: blank text and ids without an owner record nothing (0.109833ms)
﹣ postgres: the first admitted message names the conversation; later ones mark it used (0.035834ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: lists only the given owners, newest first, and at most the limit (0.028875ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: blank text and ids without an owner record nothing (0.034292ms) # set DURABLE_TEST_POSTGRES=1
✔ route: only admitted messages are recorded, and only the owner and aliases can list them (14.073625ms)
✔ route: a failing index does not fail the turn (0.719167ms)
✔ postgres index shares one table setup between concurrent first calls and retries a failed one (0.169666ms)
ℹ tests 9
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 3
ℹ todo 0
ℹ duration_ms 88.578834
$ node --test scripts/skill-map.test.mjs scripts/skill-map-store.test.mjs
✔ sqlite: [tables] writes a map and its checks and reads them back (4.99575ms)
✔ sqlite: [append-only] the store has no update or delete, and a replayed row is not written twice (2.108375ms)
✔ sqlite: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (3.930709ms)
✔ sqlite: [replay] a replayed judgment of one submission is one effective check, after reopening too (3.337916ms)
✔ sqlite: [stamps] stored checks carry the server turn and time; input turn or at is rejected (2.050166ms)
✔ sqlite: [stamps] code forces aided after help on that room and unprompted false on a card (2.209458ms)
﹣ postgres: [tables] writes a map and its checks and reads them back (0.036625ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [append-only] the store has no update or delete, and a replayed row is not written twice (0.033292ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (0.052ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [replay] a replayed judgment of one submission is one effective check, after reopening too (0.039583ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] stored checks carry the server turn and time; input turn or at is rejected (0.023ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] code forces aided after help on that room and unprompted false on a card (0.035667ms) # set DURABLE_TEST_POSTGRES=1
✔ sqlite: [alias] a guest map is readable after the guest signs in, through History's aliases (0.562417ms)
✔ sqlite: [logs] no log line carries a check row or misconception text (0.392791ms)
▶ draw_map
  ✔ [draw-map] accepts a valid map and sets version 1 and target level 4 (0.639167ms)
  ✔ [draw-map] rejects a cycle (0.115959ms)
  ✔ [draw-map] rejects a dangling door (0.054625ms)
  ✔ [draw-map] rejects a duplicate id (0.0475ms)
  ✔ [draw-map] rejects zero goal rooms (0.042375ms)
  ✔ [draw-map] rejects two goal rooms (0.043666ms)
  ✔ [draw-map] rejects an unreachable goal (0.051875ms)
  ✔ [draw-map] rejects a self door (0.04225ms)
  ✔ [draw-map] rejects fewer than 4 rooms (0.146709ms)
  ✔ [draw-map] rejects a bad room id (0.081542ms)
  ✔ [draw-map] rejects replaces on a first draw (0.052125ms)
  ✔ [draw-map] a re-draw keeps the map id and raises the version (0.071417ms)
✔ draw_map (1.901959ms)
▶ record_check
  ✔ [record-check] accepts a valid check unchanged (0.354458ms)
  ✔ [record-check] rejects an unknown roomId (0.049ms)
  ✔ [record-check] rejects reasoned on a free check (0.03825ms)
  ✔ [record-check] rejects a misconception on a correct check (0.034ms)
  ✔ [record-check] accepts a misconception on a wrong check (0.049459ms)
  ✔ [record-check] forces aided after a reveal on that room, whatever the input says (0.043291ms)
  ✔ [record-check] a reveal on another room or outside the window does not force aided (0.0805ms)
  ✔ [record-check] forces unprompted false on a card check (0.032917ms)
  ✔ [record-check] rejects turn and at in the tool input (0.060916ms)
✔ record_check (0.848ms)
▶ derived table
  ✔ [derived] level comes from checks; no checks is level 0 (1.061875ms)
  ✔ [derived] cleared means level at or above the map target level (0.142083ms)
  ✔ [derived] open: no doors, or every room behind its doors cleared (0.145542ms)
  ✔ [derived] fogged: not open and not next to an open room (0.041417ms)
  ✔ [derived] you are here is the room of the latest check (0.063208ms)
  ✔ [derived] trail lists rooms in the order first checked, detours included (0.049875ms)
  ✔ [derived] helped: any reveal or aided check on the room (0.0735ms)
  ✔ [derived] an aided correct answer does not raise a level past 3 (0.034917ms)
  ✔ [derived] a card answer without sound reasoning does not count (0.366584ms)
  ✔ [derived] a check right after a reveal on that room does not count (0.094875ms)
  ✔ [derived] a failed review lowers the level by one and needs fresh evidence to rise again (0.077125ms)
  ✔ [derived] a wrong aided check does not lower a level (0.0465ms)
  ✔ [derived] last checked is the time of the latest counting check (0.049375ms)
  ✔ [derived] open misconception: wrong or partial with a misconception and no later correct unaided check (0.110125ms)
  ✔ [derived] confident error: a wrong check with confidence sure (0.045417ms)
  ✔ [derived] one effective check per submission and room; a correction replaces it in place (0.050875ms)
✔ derived table (2.610208ms)
▶ level evidence
  ✔ [level] 0: a wrong answer with no misconception shows no footing (0.091375ms)
  ✔ [level] 1: a placement or a wrong answer that shows the learner knows the term (0.058333ms)
  ✔ [level] 2: a correct or partial answer of any kind (0.068083ms)
  ✔ [level] 3: an aided correct answer reaches 3, not 4 (0.069125ms)
  ✔ [level] placement never sets more than 3 and never counts toward 4 (0.06725ms)
  ✔ [level] 4: two counting checks on separate questions, one an unprompted free recall (0.074125ms)
  ✔ [level] 5 needs level 4 plus a correct defend and a correct teach_back (0.08475ms)
  ✔ [level] the goal room opens only when every other room is cleared (0.081458ms)
  ✔ [level] the goal room clears only after every other room and all final checks pass (0.25975ms)
✔ level evidence (0.959ms)
▶ early rooms
  ✔ [early] a room checked before its door opens is marked early and opens nothing (0.235875ms)
  ✔ [early] the same room checked after its door opens is not early and counts (0.064ms)
✔ early rooms (0.335834ms)
ℹ tests 62
ℹ suites 5
ℹ pass 56
ℹ fail 0
ℹ cancelled 0
ℹ skipped 6
ℹ todo 0
ℹ duration_ms 89.960333
$ node --test scripts/guest-turns.test.mjs
✔ guest turn gate allows registered users without turn cap (13.853458ms)
✔ guest allowance is ten turns (0.083625ms)
✔ guest turn gate enforces 10-turn limit for guests and increments counter (3.509458ms)
✔ guest quota counts only admitted turns and survives raw downstream responses (2.311ms)
✔ past the limit, only answers to an open card are admitted, for 4 more turns (#185) (2.830667ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 92.682375
$ node --test scripts/oauth.test.mjs
✔ OAuth login routes redirect with PKCE parameters and set oauth_state cookie (10.762917ms)
✔ OAuth callback rejects missing or invalid state parameters (0.625458ms)
✔ Google callback creates a new user from the guest session and keeps the session id (4.388459ms)
✔ Google callback links a returning guest to an existing account via alias (2.172625ms)
✔ switching between Google accounts keeps separate registered identities (1.871291ms)
✔ Google callback attaches a new provider to an existing email user (0.965583ms)
✔ Google callback rejects unverified email without touching the session (0.654791ms)
✔ GitHub callback creates a user from a verified primary email (0.936292ms)
✔ GitHub callback rejects when no email is verified (0.745458ms)
✔ GitHub email selection prefers verified non-noreply addresses (0.095417ms)
✔ GitHub callback accepts a verified secondary email when the primary is unverified (1.232459ms)
✔ OAuth callback redirects to auth_failed when token exchange fails (1.013667ms)
✔ OAuth callback rejects a mismatched state parameter (1.376708ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 95.360792
$ node --test scripts/questionnaire-ui.test.mjs
▶ parseQuestionnaireDefinition
  ✔ a complete card (0.834375ms)
  ✔ freeform input without choices (0.091417ms)
  ✔ missing card kind and submit label (0.089875ms)
  ✔ an extra card field (0.041459ms)
  ✔ zero items (0.037667ms)
  ✔ two items (0.03725ms)
  ✔ a name starting with a digit (0.037625ms)
  ✔ no choices or freeform input (0.041916ms)
  ✔ duplicate choice values (0.047167ms)
  ✔ a multi-select quiz (0.063833ms)
  ✔ a list of 7 choices (0.062333ms)
  ✔ a list of 8 choices (0.03725ms)
  ✔ a list of 9 choices (0.032417ms)
  ✔ a submit label of length 0 (0.049708ms)
  ✔ a submit label of length 1 (0.0345ms)
  ✔ a submit label of length 2 (0.024541ms)
  ✔ a submit label of length 79 (0.041416ms)
  ✔ a submit label of length 80 (0.026708ms)
  ✔ a submit label of length 81 (0.030958ms)
  ✔ a item name of length 0 (0.036292ms)
  ✔ a item name of length 1 (0.025708ms)
  ✔ a item name of length 2 (0.02075ms)
  ✔ a item name of length 63 (0.019ms)
  ✔ a item name of length 64 (0.01925ms)
  ✔ a item name of length 65 (0.016916ms)
  ✔ a prompt of length 0 (0.019958ms)
  ✔ a prompt of length 1 (0.023125ms)
  ✔ a prompt of length 2 (0.026792ms)
  ✔ a prompt of length 319 (0.018667ms)
  ✔ a prompt of length 320 (0.017125ms)
  ✔ a prompt of length 321 (0.016584ms)
  ✔ a item description of length 0 (0.022334ms)
  ✔ a item description of length 1 (0.020667ms)
  ✔ a item description of length 2 (0.018958ms)
  ✔ a item description of length 399 (0.018708ms)
  ✔ a item description of length 400 (0.260209ms)
  ✔ a item description of length 401 (0.045084ms)
  ✔ a choice value of length 0 (0.046458ms)
  ✔ a choice value of length 1 (0.029334ms)
  ✔ a choice value of length 2 (0.0235ms)
  ✔ a choice value of length 119 (0.019208ms)
  ✔ a choice value of length 120 (0.017916ms)
  ✔ a choice value of length 121 (0.023708ms)
  ✔ a choice label of length 0 (0.029958ms)
  ✔ a choice label of length 1 (0.029541ms)
  ✔ a choice label of length 2 (0.018625ms)
  ✔ a choice label of length 159 (0.015958ms)
  ✔ a choice label of length 160 (0.020292ms)
  ✔ a choice label of length 161 (0.020583ms)
  ✔ a choice description of length 0 (0.025708ms)
  ✔ a choice description of length 1 (0.021042ms)
  ✔ a choice description of length 2 (0.016333ms)
  ✔ a choice description of length 259 (0.015ms)
  ✔ a choice description of length 260 (0.020875ms)
  ✔ a choice description of length 261 (0.02075ms)
  ✔ a shortcut of length 0 (0.022917ms)
  ✔ a shortcut of length 1 (0.022125ms)
  ✔ a shortcut of length 2 (0.02075ms)
  ✔ a freeform label of length 0 (0.020541ms)
  ✔ a freeform label of length 1 (0.017625ms)
  ✔ a freeform label of length 2 (0.021459ms)
  ✔ a freeform label of length 159 (0.025334ms)
  ✔ a freeform label of length 160 (0.023458ms)
  ✔ a freeform label of length 161 (0.013083ms)
  ✔ a placeholder of length 0 (0.018458ms)
  ✔ a placeholder of length 1 (0.0145ms)
  ✔ a placeholder of length 2 (0.020708ms)
  ✔ a placeholder of length 179 (0.015708ms)
  ✔ a placeholder of length 180 (0.015208ms)
  ✔ a placeholder of length 181 (0.018375ms)
✔ parseQuestionnaireDefinition (3.836791ms)
▶ questionnaireFromReplyData
  ✔ no data (0.037875ms)
  ✔ no writes (0.010375ms)
  ✔ two cards (0.023375ms)
  ✔ a malformed last card (0.0405ms)
✔ questionnaireFromReplyData (0.161042ms)
▶ questionnaireFromParts
  ✔ no parts (0.032708ms)
  ✔ text followed by a card (0.029875ms)
  ✔ two cards mixed with text (0.020459ms)
  ✔ a malformed last card (0.01325ms)
✔ questionnaireFromParts (0.12725ms)
▶ formatQuestionnaireAnswers
  ✔ a choice and freeform reasoning (0.091459ms)
  ✔ reasoning with another choice, commas, and a line break (#259) (0.013417ms)
  ✔ reasoning without a choice (0.010042ms)
  ✔ the learner skips (0.010125ms)
  ✔ no answer for this item (0.009709ms)
  ✔ a hint replaces a selection and reasoning (0.011667ms)
  ✔ the learner chooses unknown (0.008875ms)
  ✔ a stored value with no matching label (0.012625ms)
  ✔ multiple selected values (0.013542ms)
✔ formatQuestionnaireAnswers (0.236125ms)
▶ sameQuestion
  ✔ accepts a different display order and shortcuts (0.072333ms)
  ✔ absent card (0.210458ms)
  ✔ different kind (0.027834ms)
  ✔ different prompt (0.013917ms)
  ✔ different description (0.0105ms)
  ✔ multiple selections allowed (0.009541ms)
  ✔ freeform input removed (0.008708ms)
  ✔ fewer choices (0.008625ms)
  ✔ different labels (0.009375ms)
✔ sameQuestion (0.447292ms)
ℹ tests 96
ℹ suites 5
ℹ pass 96
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 63.017709
$ node --test scripts/present-question.test.mjs scripts/question-choice-shuffle.test.mjs
▶ questionnaireFromPresentQuestion
  ✔ keeps an explicit choice value when later labels repeat (0.520458ms)
✔ questionnaireFromPresentQuestion (0.83575ms)
▶ looksLikeUnboxedChoices
  ✔ empty reply (0.35025ms)
  ✔ open question (0.213209ms)
  ✔ one choice after a prompt (0.10675ms)
  ✔ two numbered choices after a question (0.05775ms)
  ✔ two lettered choices after a prompt (0.032333ms)
  ✔ two lettered choices without a prompt (0.028ms)
  ✔ two bullets after a question (0.065708ms)
  ✔ blank line between choices (0.0545ms)
  ✔ four numbered choices with a long first option (0.048958ms)
  ✔ seven choices (0.508458ms)
  ✔ eight choices (0.030167ms)
  ✔ nine choices (0.020291ms)
  ✔ numbered explanation (0.025208ms)
  ✔ subskills before an open question (0.016375ms)
  ✔ fenced skill map before a question (0.01625ms)
  ✔ fenced commands before a question (0.019042ms)
  ✔ lettered choices inside a closing code block (0.015083ms)
  ✔ bold lettered choices, then a closing question (0.018166ms)
  ✔ lettered choices, then a closing question (0.014375ms)
  ✔ bold lettered choices (0.013584ms)
  ✔ lettered points, then a closing statement (0.02625ms)
✔ looksLikeUnboxedChoices (1.939708ms)
▶ presentQuestionRetryReason
  ✔ choices without a card (0.076458ms)
  ✔ choices after a failed card (0.0385ms)
  ✔ choices after another tool succeeded (0.014833ms)
  ✔ choices with a card (0.018625ms)
  ✔ failed card followed by a successful card (0.012291ms)
  ✔ choices still unboxed after a retry (0.022375ms)
  ✔ open question without a card (0.015917ms)
✔ presentQuestionRetryReason (0.266334ms)
✔ retries once when the card is written as JSON text instead of a call (#164) (0.032542ms)
✔ production cards: 4000 call-id first/retry pairs, each position within 120 of 1000 (125.885916ms)
ℹ first correct-choice counts: 1001, 972, 1025, 1002
ℹ retry correct-choice counts: 1077, 1005, 902, 1016
✔ replay keeps order but new calls vary identical cards; labels and values stay paired (1.355833ms)
✔ summary choices stay last in their original relative order (0.654917ms)
✔ self-contained unshuffled tool makes the production distribution regression fail (162.010292ms)
ℹ tests 34
ℹ suites 3
ℹ pass 34
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 348.312334
$ node --test scripts/reveal.test.mjs
▶ parseRevealDefinition
  ✔ a hint without a target (0.806042ms)
  ✔ a worked_example without a target (0.041208ms)
  ✔ a partial without a target (0.040875ms)
  ✔ a full_answer without a target (0.039417ms)
  ✔ an explicit answer request (0.064792ms)
  ✔ a declined answer request (0.0255ms)
  ✔ a string requested flag (0.071708ms)
  ✔ a number requested flag (0.036584ms)
  ✔ a null requested flag (0.038208ms)
  ✔ the published example (0.089292ms)
  ✔ a padded Unicode target (0.045ms)
  ✔ an absent definition (0.026958ms)
  ✔ an empty record (0.031792ms)
  ✔ an unknown kind (0.018875ms)
  ✔ an extra property (0.021667ms)
  ✔ a blank target (0.025792ms)
  ✔ a 1-character target (0.043542ms)
  ✔ a 2-character target (0.026625ms)
  ✔ a 319-character target (0.023375ms)
  ✔ a 320-character target (0.013917ms)
  ✔ a 321-character target (0.015125ms)
✔ parseRevealDefinition (2.076334ms)
▶ revealFromParts
  ✔ no parts (0.03575ms)
  ✔ an unrelated part (0.01475ms)
  ✔ two marks (0.015333ms)
  ✔ a mark followed by text (0.013333ms)
  ✔ a malformed final mark (0.016375ms)
✔ revealFromParts (0.141667ms)
▶ revealFromReply
  ✔ no reply data (0.033125ms)
  ✔ no reveal writes (0.013625ms)
  ✔ a later full answer after a hint (0.012875ms)
  ✔ a malformed final write after a hint (0.012084ms)
✔ revealFromReply (0.114208ms)
ℹ tests 30
ℹ suites 3
ℹ pass 30
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 54.070792
$ node --import tsx --test scripts/reveal-ui.test.mjs
✔ hint survives history and labels active and earlier supplied text (32.212042ms)
✔ worked_example survives history and labels active and earlier supplied text (3.000917ms)
✔ partial survives history and labels active and earlier supplied text (2.554792ms)
✔ full_answer survives history and labels active and earlier supplied text (2.275416ms)
✔ a reveal without supplied prose does not show a label (1.048292ms)
✔ an answered card shows its question and the answer shows as the learner's (1.050166ms)
✔ earlier steps preserve the learner’s literal symbols and line breaks (0.340917ms)
✔ earlier steps show the original question after setup and keep it outside the tutor hint (1.158542ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 496.15775
$ node --import tsx --test scripts/history-empty.test.mjs
1:48:39 AM [vite] (client) Re-optimizing dependencies because vite config has changed
▶ History through the production caller and chat surface
  ▶ guest
    ✔ exact empty heading (0.644541ms)
    ✔ one primary start action (0.307083ms)
  ✔ guest (200.554292ms)
  ✔ draft (162.004625ms)
  ✔ registered (165.327792ms)
  ✔ loading (205.017625ms)
  ✔ error (207.949417ms)
  ✔ populated (168.882208ms)
  ✔ legacy (165.370542ms)
✔ History through the production caller and chat surface (1592.494459ms)
✔ the former empty view fails the same assertions (9.381292ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1985.483083
$ node --test scripts/ask-before-reveal.test.mjs
✔ full_answer: see-it, intermediate text and restored pending choice (2403.259542ms)
✔ full_answer: try-once-more, intermediate text and restored pending choice (2067.166416ms)
✔ worked_example: see-it, intermediate text and restored pending choice (2308.915417ms)
✔ worked_example: try-once-more, intermediate text and restored pending choice (2047.076083ms)
✔ prose that answers a no-text correction never reaches the browser, live or settled (151.21675ms)
✔ Try once more hides a marked hint and settles only the corrected question (1695.365083ms)
✔ Try once more rejects repeated bad replies and can be retried after reopening (1511.827958ms)
✔ an unmarked reply streams before settlement (301.558917ms)
✔ full_answer: an explicit answer request needs no consent card (483.016375ms)
✔ full_answer: a first message that asks a question and asks for the answer shows it with no card (#133) (1472.293791ms)
✔ full_answer: consent line keeps the default without a target (821.05825ms)
✔ full_answer: consent line never shows a target that states the answer (826.199333ms)
✔ worked_example: an explicit answer request needs no consent card (485.029916ms)
✔ worked_example: a first message that asks a question and asks for the answer shows it with no card (#133) (1474.318542ms)
✔ worked_example: consent line keeps the default without a target (825.182208ms)
✔ worked_example: consent line never shows a target that states the answer (826.969958ms)
✔ hint arrives without a consent card and keeps its provenance (495.2355ms)
✔ partial arrives without a consent card and keeps its provenance (484.383542ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 20834.206583
$ node --test scripts/conversation-client.test.mjs scripts/storage-failure.test.mjs scripts/storage-navigation-failure.test.mjs scripts/conversation-controls.test.mjs
✔ a reader ignores another tab’s turn and closes the stream when its own reply settles (11.99825ms)
(node:52838) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ reconnects back off when each connection closes after replaying the same pending turn (3.478084ms)
✔ recheck waits longer than a mid-stream FreeLLMAPI teaching reply (0.075417ms)
✔ forwards admission-read stream events to the conversation listener (0.633417ms)
✔ a 404 read leaves the admission in recovery without resending (0.1365ms)
✔ cancel before observed admission sends no Cancel and never enables resend (0.278084ms)
✔ a delayed admission after Cancel lets recheck stop that submission by id (0.155625ms)
✔ cancel during send waits for admission, then stops only that submission (0.13425ms)
✔ send interruption before observed admission recovers without resend (0.105416ms)
✔ cancel after admission waits for an aborted settlement before saying Canceled (0.131ms)
✔ renders the reply when completion wins the cancel race (0.256125ms)
✔ a bounded abort failure becomes recoverable and never claims the reply stopped (0.088333ms)
✔ bare-id recheck does not complete a marker-only reply from prior-turn tools alone (0.0915ms)
✔ an admitted observation failure reattaches to the same submission without sending again (0.061959ms)
✔ reload hydrates an unsettled admission and reads only its submissionId without overlap (0.15825ms)
✔ restore without an unsettled admission returns to idle without sending (0.030959ms)
✔ openChatConversation namespaces and reuses the stored conversation id (0.47325ms)
✔ openChatConversation keeps a stored conversation id owned by an alias (0.042375ms)
✔ Retry resends exactly once only after an aborted settlement is confirmed (0.113209ms)
✔ a confirmed failed settlement can retry once (0.075917ms)
✔ not-admitted terminal state carries the envelope error code (0.086125ms)
✔ a confirmed not-admitted send can retry once (0.051542ms)
✔ a confirmed stop can send a different message without retrying the old one (0.058041ms)
✔ rejects every overlapping admission attempt (0.077416ms)
✔ rejects oversized learner messages before admission (1.8655ms)
✔ treats an empty assistant reply as a confirmed failure (0.070208ms)
✔ treats a marker-only assistant reply as a confirmed failure (0.033042ms)
✔ completes marker-only text when the reply includes a questionnaire (0.240208ms)
✔ startNewChatConversation stores a shared reset token before reload (0.073625ms)
✔ watchChatConversationReset syncs other tabs to the new conversation id (0.06325ms)
✔ watchChatConversationReset reloads when both keys already hold the same id (0.038584ms)
✔ cancel without an active request leaves the conversation idle (0.023875ms)
✔ recheck without an active request leaves the conversation idle (0.021333ms)
✔ acknowledging a completed reply permits the next message (0.0505ms)
✔ finishing a restore or acknowledging a reply leaves a recovered admission pending (0.049458ms)
✔ send reads the guest-turn count that the server sets on an admitted guest turn (0.517708ms)
✔ the coordinator keeps the latest guest-turn count (0.0395ms)
▶ learnerMessageLengthError
  ✔ a message with 0 characters (0.269458ms)
  ✔ a message with 15999 characters (0.0385ms)
  ✔ a message with 16000 characters (0.060334ms)
  ✔ a message with 16001 characters (2.66825ms)
✔ learnerMessageLengthError (3.440625ms)
▶ chatRequestControls
  ✔ idle (0.337583ms)
  ✔ restoring (0.031708ms)
  ✔ waiting (0.035916ms)
  ✔ canceling (0.047208ms)
  ✔ outcome unknown (0.036583ms)
  ✔ completed (0.064334ms)
  ✔ aborted (0.056459ms)
  ✔ failed (0.021833ms)
  ✔ rejected (0.026583ms)
  ✔ guest allowance used (0.020375ms)
  ✔ guest card grace only (0.019375ms)
✔ chatRequestControls (0.881917ms)
▶ guestTurnsNotice
  ✔ not a guest, or no turn yet (0.07275ms)
  ✔ many turns left (0.036ms)
  ✔ three left (0.016542ms)
  ✔ two left (0.014ms)
  ✔ one left (0.022875ms)
  ✔ none left (0.012958ms)
  ✔ a card answered in grace (0.012625ms)
  ✔ the sign-in prompt already shows (0.012458ms)
✔ guestTurnsNotice (0.277ms)
▶ chatTurnErrorMessage
  ✔ provider error (0.067333ms)
  ✔ nested setup error (0.013625ms)
  ✔ flat setup error (0.012416ms)
  ✔ a failed turn with a detail (0.015167ms)
  ✔ a failed turn without a detail (0.012125ms)
  ✔ a missing terminal event (0.012166ms)
  ✔ empty response (0.27525ms)
  ✔ non-object body (0.011125ms)
  ✔ missing error type (0.0115ms)
  ✔ invalid error type (0.010916ms)
✔ chatTurnErrorMessage (0.510166ms)
▶ ChatTurnError
  ✔ includes the submission ID in its diagnostic message (0.064917ms)
✔ ChatTurnError (0.08525ms)
▶ unsettledSubmissionFromHistory
  ✔ empty history (0.05575ms)
  ✔ message without a submission (0.012708ms)
  ✔ latest pending learner message (0.022958ms)
  ✔ assistant text after a pending learner message (0.013042ms)
  ✔ latest learner message has settled (0.013958ms)
✔ unsettledSubmissionFromHistory (0.154709ms)
1:49:02 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ page-wide blocked storage uses default preferences and keeps chatting (3198.273375ms)
✔ a failed saved-ID read explains reload uncertainty and keeps chatting (970.730333ms)
✔ a saved-ID quota failure explains reload uncertainty and keeps chatting (1831.709917ms)
✔ a readable retained ID is reused without promising reload recovery (962.624333ms)
✔ blocked: start preserves work and explains failure (3296.796042ms)
1:49:07 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: start rejects pre-fix navigation (2496.607792ms)
✔ blocked: history preserves work and explains failure (4538.954875ms)
1:49:15 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: history rejects pre-fix navigation (3927.48175ms)
✔ read: start preserves work and explains failure (2918.287042ms)
✔ read: start rejects pre-fix navigation (2445.106042ms)
✔ read: history preserves work and explains failure (4387.971ms)
✔ read: history rejects pre-fix navigation (3918.357666ms)
✔ quota: start preserves work and explains failure (2876.740208ms)
1:49:34 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: start rejects pre-fix navigation (2409.926958ms)
✔ quota: history preserves work and explains failure (4364.637167ms)
1:49:43 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: history rejects pre-fix navigation (3953.290458ms)
ℹ tests 92
ℹ suites 6
ℹ pass 92
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 41749.086083
$ node --test scripts/chat-turns.test.mjs
✔ projects only visible learner and assistant turns from conversation history (1.472542ms)
✔ projects assistant tool calls from dynamic-tool parts (0.167583ms)
✔ keeps mark_reveal off the card and skips a reveal-only empty turn (0.099ms)
✔ shows card answers and steering in the learner's own words (0.151167ms)
✔ only explicit Hint and Try on my own keep a draft attached to the same question (0.246209ms)
✔ I don't know keeps the draft only when the same card comes back (0.127958ms)
✔ history pairs a card answer with the card it answers (0.075375ms)
✔ a card answer shows the choice and the reasoning as two labelled parts (0.295791ms)
✔ an older multiple-choice answer whose reasoning starts with a label shows intact (0.106166ms)
✔ an older single-choice answer shows one choice and the reasoning as typed (0.109792ms)
✔ a saved card answer shows its submitted fields with the question it answers (0.141542ms)
✔ dedupes only an adjacent failed or aborted learner retry with the same text (0.077834ms)
✔ dedupes a contiguous aborted submission group with a partial assistant before its retry (0.044333ms)
✔ preserves a non-adjacent failed same-text attempt across another exchange (0.041958ms)
✔ splits the latest learner and closing reply into the current beat (0.047209ms)
✔ groups earlier turns into learner-started steps (0.051791ms)
✔ displayLabel for Assistant (0.025584ms)
✔ displayLabel for You (0.015375ms)
✔ displayLabel for Error (0.0115ms)
✔ a conversation with no replies keeps the learner turns current (0.024708ms)
✔ an error closes the latest learner turn (0.02375ms)
✔ adjacent completed submissions retain the same learner words (0.037041ms)
✔ projects the routed model from assistant response metadata (0.051542ms)
✔ skips marker-only assistant history rows after stripping (0.024916ms)
✔ strips internal assistant markers before history is shown (0.023583ms)
✔ assistant text removes only parentheticals or sentences naming internal tools (0.731458ms)
✔ a reply after Try once more shows only the question, never notes on the reveal (#136) (0.106291ms)
✔ learnerVisibleText removes stacked internal markers (0.020417ms)
✔ a marked help action stays an action after reload and an unmarked answer keeps its words (0.096333ms)
✔ history keeps a failed help tap when the next submission has the same typed words (0.041792ms)
✔ retries dedupe only when they used the same button on the same card (0.239542ms)
ℹ tests 31
ℹ suites 0
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 70.448375
$ node --test scripts/live-reply.test.mjs
✔ live text from the server events equals the settled reply text, across text, tool call, text (1.690958ms)
✔ a reply of several messages shows its last, as the settled reply does (0.071625ms)
✔ leading markers are stripped when complete and held while half-arrived (0.092875ms)
✔ live text hides completed and unfinished bookkeeping that names internal tools (0.8235ms)
✔ only text deltas reach the learner; reasoning and other events do not (0.34525ms)
✔ a mark_reveal call marks the live text as soon as it arrives (0.2185ms)
✔ text the server would still check for an unmarked reveal waits for the mark (0.110917ms)
✔ a reveal cue mid-stream freezes the text already shown until the mark arrives (0.070958ms)
✔ a turn held from its start still shows nothing (0.067375ms)
✔ a question card takes the text's own question away once it arrives, as the settled reply does (#163) (0.187375ms)
✔ a repeated message start preserves the text already received (0.039125ms)
✔ a malformed second mark preserves the last valid reveal (0.048916ms)
✔ the latest valid reveal describes the live reply (0.051791ms)
✔ a settled submission with no assistant reply has no text or data (0.0295ms)
✔ the settled reply joins text and keeps ordered data and metadata from its last message (0.046875ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 67.529333
$ node --test scripts/learner-text.test.mjs
✔ #25 a leading marker never reaches the learner, live or settled (1.831333ms)
✔ #117 reasoning in closed think tags never reaches the learner, live or settled (0.209875ms)
✔ #117 reasoning in an unclosed think tag never reaches the learner, live or settled (0.153625ms)
✔ #116 a tool name in bookkeeping never reaches the learner, live or settled (0.441667ms)
✔ #131 a literal "(no text)" never reaches the learner, live or settled (0.078458ms)
✔ #136 a reveal note never reaches the learner, live or settled (0.160917ms)
✔ #164 a present_question call written as text never reaches the learner, live or settled (1.170416ms)
✔ a broken card input written as the whole reply never reaches the learner, live or settled (0.138791ms)
✔ a mark_reveal input written as the reply after See it never reaches the learner, live or settled (0.117875ms)
✔ a mark_reveal input written before the reveal never reaches the learner, live or settled (0.185083ms)
✔ a reveal note in the reply itself (first live eval wording) never reaches the learner, live or settled (0.24725ms)
✔ text beside a question card drops the questions it ends on and keeps the feedback (#163) (0.975208ms)
✔ a reply gives help and then ends on its question only when the question comes last (#163) (0.059125ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 70.436791
$ node --test scripts/sound-cues.test.mjs
1:49:44 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ Sound defaults off and the plain menu toggle saves its state (3548.693208ms)
✔ saved Sound on requires a user gesture before audio can start (465.318167ms)
✔ one fresh reply ticks only after completion, quietly and briefly (1866.978709ms)
✔ marked assistance stays silent for hints and supplied answers (2363.921167ms)
✔ restored history and recovered completion stay silent (741.946208ms)
✔ Sound off stays silent, including when turned off during a reply (2960.681917ms)
✔ reduced motion stays silent even when changed during a reply (1835.300333ms)
✔ duplicate completion delivery produces one tick total (1834.213708ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15801.126333
$ node --test --test-concurrency=1 scripts/menu-control-accessibility.test.mjs scripts/menu-focus-return.test.mjs scripts/large-text-dialogs.test.mjs
1:50:00 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ 32 px browser font: local draft warning and actions (3296.438667ms)
✔ 32 px browser font: question-card warning and actions (2588.25275ms)
✔ 32 px browser font: History return stays visible and works (1165.097333ms)
✔ frozen old layout fails the same horizontal containment check (687.271916ms)
✔ menu and sound expose their state at 390px (871.187916ms)
✔ menu and sound expose their state at 1280px (420.334083ms)
✔ the same assertions reject old controls and incorrect pressed states (30252.707458ms)
✔ menu returns focus to the accessible opener at 390px (2424.174708ms)
✔ menu returns focus to the accessible opener at 1280px (388.013917ms)
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 42974.523959
$ node --test scripts/cross-tab.test.mjs scripts/start-over-empty-session.test.mjs scripts/start-over-work-at-risk.test.mjs scripts/start-over-loss-description.test.mjs
✔ an idle tab shows a turn another tab finished, without a reload (#177) (1404.917833ms)
✔ a tab told "Not sent" keeps its Retry notice when the other tab finishes (1341.487333ms)
✔ Start over does nothing when both tabs and the conversation are empty (2454.642125ms)
✔ Start over still warns about a real composer draft and cancel keeps it (1978.854875ms)
✔ loss description names local work honestly and cancel preserves it (2611.347208ms)
✔ loss description names other-tab work honestly and cancel preserves it (2250.2445ms)
✔ loss description names card work honestly and cancel preserves it (1966.183833ms)
✔ loss description names past work honestly and cancel preserves it (2135.496ms)
✔ other-tab protection uses all work, not just the composer (2801.616667ms)
✔ card protection uses all work, not just the composer (3011.5835ms)
✔ other-tab protection rejects a composer-only detector (1723.894583ms)
✔ card protection rejects a composer-only detector (2475.509459ms)
✔ past turns with no unsent work still need confirmation and cancel retains them (2161.696334ms)
✔ another tab clearing its draft makes the session empty again (3177.645542ms)
✔ another tab reloading restores its draft and warning (2187.937542ms)
✔ closing a draft tab removes its work flag (1698.561041ms)
✔ empty work is stored only as a boolean flag and timestamp, never as text or answers (405.607375ms)
✔ card work is stored only as a boolean flag and timestamp, never as text or answers (412.915958ms)
✔ blocked storage keeps a conservative warning instead of assuming other tabs are empty (1764.741959ms)
✔ a suspended page keeps its flag and refreshes it on pageshow (3551.16275ms)
✔ a different learner's work flag does not make this learner's session nonempty (1761.584667ms)
✔ confirmed Start over resets both tabs and clears their work flags (3308.437417ms)
✔ malformed and expired empty flags do not warn on an empty session and are removed (1784.751292ms)
✔ an expired flag with work, as from a frozen tab, still warns and is removed only on confirm (1991.965167ms)
✔ confirmed Start over removes expired flags without touching another learner (1952.311834ms)
✔ idle live flags refresh past expiry and disposal removes listeners and heartbeat (403.494166ms)
ℹ tests 26
ℹ suites 0
ℹ pass 26
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 36775.192167
$ node --test scripts/tool-card.test.mjs
✔ projects dynamic-tool parts into name, state, and output (0.572625ms)
✔ stream events advance one tool from running to done or failed (0.114917ms)
✔ a late input event does not reopen a settled tool (0.037542ms)
✔ formatToolOutput with plain text (0.030667ms)
✔ formatToolOutput with object output (0.030416ms)
✔ formatToolOutput with null (0.031208ms)
✔ formatToolOutput with undefined (0.036167ms)
✔ formatToolOutput with a bigint (0.026291ms)
✔ formatToolOutput with 7999 characters (0.042958ms)
✔ formatToolOutput with 8000 characters (0.047166ms)
✔ formatToolOutput with 8001 characters (0.035292ms)
✔ toolStateLabel for running (0.0375ms)
✔ toolStateLabel for done (0.018959ms)
✔ toolStateLabel for failed (0.015041ms)
✔ a failure received before its input shows the error under a generic tool name (0.035ms)
✔ a failed question tool still shows the error (0.032083ms)
✔ a tool with no output has nothing to show (0.0195ms)
✔ keeps present_question output off the card once the form is up (0.027083ms)
✔ keeps mark_reveal off the card, and present_question once the form is up (0.057833ms)
ℹ tests 19
ℹ suites 0
ℹ pass 19
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57.159584
$ node --test scripts/thinking.test.mjs
✔ the pending browser snapshot contains only public message and settlement fields (0.531667ms)
✔ the settled browser snapshot contains only public message and settlement fields (0.060834ms)
✔ live events stream reply text only, even while reasoning arrives first (0.114625ms)
✔ a reveal call reaches the browser before the text it labels, even in one poll (0.08925ms)
✔ a failed tool sends its error once across repeated polls (0.073166ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 50.163458
$ node --import tsx --test scripts/chat-markdown.test.mjs
✔ malformed table-like text terminates and remains readable (41.633083ms)
✔ each code copy control resets independently (30.637667ms)
✔ repeated copies reset once and destroyed renderers clear pending resets (5.740958ms)
✔ a clipboard write resolved after destroy cannot schedule a stale reset (2.470041ms)
✔ a clipboard write resolved after update cannot schedule a stale reset (2.945125ms)
✔ a rejected clipboard write does not announce a successful copy (2.318583ms)
✔ treats raw HTML as paragraph text (0.124667ms)
✔ rejects unsafe hrefs and keeps http(s), mailto, and relative links (0.087542ms)
✔ keeps parentheses inside markdown link hrefs (0.085ms)
✔ keeps pipes inside inline code and escaped cells (0.199583ms)
▶ parseMarkdownBlocks
  ✔ blank input (0.07075ms)
  ✔ a paragraph with Windows line breaks (0.033041ms)
  ✔ a first-level heading (0.015834ms)
  ✔ a sixth-level heading (0.014042ms)
  ✔ seven heading markers (0.024125ms)
  ✔ a quote on two lines (0.013875ms)
  ✔ two hyphens (0.01225ms)
  ✔ three hyphens (0.011458ms)
  ✔ a code fence with a language (0.017375ms)
  ✔ an open code fence (0.013834ms)
  ✔ a continued list item (0.02925ms)
  ✔ a change from ordered to unordered items (0.03175ms)
  ✔ table rows with missing and extra cells (0.057083ms)
✔ parseMarkdownBlocks (0.494333ms)
▶ parseInline
  ✔ empty text (0.046917ms)
  ✔ plain Unicode (0.018375ms)
  ✔ an escaped marker (0.015416ms)
  ✔ an unfinished code span (0.013333ms)
  ✔ literal formatting in a code span (0.011083ms)
  ✔ strong text (0.016958ms)
  ✔ emphasized text (0.038125ms)
  ✔ strong and emphasized text (0.014667ms)
  ✔ underscores in an identifier (0.021958ms)
  ✔ a link with formatted text (0.016833ms)
  ✔ image alt text (0.011542ms)
  ✔ an unfinished link (0.011417ms)
✔ parseInline (0.313292ms)
▶ compactMarkdownText
  ✔ empty text (0.039334ms)
  ✔ a heading and paragraph (0.037667ms)
  ✔ a quote with inline code (0.01325ms)
  ✔ a list with emphasis and a link (0.021875ms)
  ✔ a code block with extra whitespace (0.012375ms)
  ✔ a table with inline formatting (0.022166ms)
  ✔ a separator between two paragraphs (0.02525ms)
✔ compactMarkdownText (0.215209ms)
▶ safeHref
  ✔ a blank address (0.028167ms)
  ✔ a document name containing whitespace (0.010125ms)
  ✔ a URL with outer whitespace (0.010834ms)
  ✔ a plain HTTP address (0.010833ms)
  ✔ an uppercase HTTP scheme (0.00925ms)
  ✔ a relative document (0.00875ms)
  ✔ a query on the current page (0.02325ms)
✔ safeHref (0.142ms)
✔ an empty update hides the previous turn and the next update restores it (2.110958ms)
✔ copy writes the text of the selected code block (4.790459ms)
ℹ tests 51
ℹ suites 4
ℹ pass 51
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 459.787666
$ node --test scripts/dictation.test.mjs
✔ detects unprefixed, prefixed, and unsupported constructors (0.5115ms)
✔ starts synchronously from click and projects starting, listening, stopping, and idle (0.593167ms)
✔ a final Send message command strips itself and submits once after end (0.394792ms)
✔ removes interim words withdrawn by the speech service before the final send command (0.150458ms)
✔ matches only Send message in final command position (0.043792ms)
✔ voice send fails closed for empty, non-command, and errored transcripts (0.247958ms)
✔ trusted typing, paste, and composition edits preserve their value and invalidate late results (0.123ms)
✔ a starter change takes precedence over a late dictation result (0.063833ms)
✔ stopForReview blocks active submission until recognition ends (0.075625ms)
✔ dictation waits two seconds for recognition to end before it aborts capture (0.251959ms)
✔ cancel and request locking abort capture and ignore late events (0.074875ms)
✔ permission denial disables dictation for the page session and never restarts (0.08425ms)
✔ unexpected end and backgrounding never leave a false listening state (0.047875ms)
✔ destroy removes listeners, aborts capture, and prevents late mutation (0.031833ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 54.286542
$ node --test --test-concurrency=1 scripts/composer-tap-focus.test.mjs scripts/composer-draft-selection.test.mjs scripts/composer-long-draft.test.mjs
✔ chromium 390x664: blank taps preserve draft and caret (784.866083ms)
✔ chromium 375x667: blank taps preserve draft and caret (543.693ms)
✔ webkit 390x664: blank taps preserve draft and caret (902.155333ms)
✔ webkit 375x667: blank taps preserve draft and caret (734.597417ms)
✔ a late dictation result preserves the selected starter and the learner’s words (742.9585ms)
✔ chromium 390x664: the line being typed stays above the fade (733.8555ms)
✔ chromium 375x667: the line being typed stays above the fade (497.600333ms)
✔ webkit 390x664: the line being typed stays above the fade (800.40725ms)
✔ webkit 375x667: the line being typed stays above the fade (797.100333ms)
✔ chromium 390x664: composer touch actions (875.473333ms)
✔ chromium 390: unsupported speech and noninteractive composer (489.680583ms)
✔ chromium 390: old inert-footer behavioral baseline rejects touch typing (5465.485416ms)
✔ chromium 375x667: composer touch actions (655.34975ms)
✔ chromium 375: unsupported speech and noninteractive composer (476.639458ms)
✔ chromium 375: old inert-footer behavioral baseline rejects touch typing (5486.506625ms)
✔ webkit 390x664: composer touch actions (797.623833ms)
✔ webkit 390: unsupported speech and noninteractive composer (659.478083ms)
✔ webkit 390: old inert-footer behavioral baseline rejects touch typing (5706.746459ms)
✔ webkit 375x667: composer touch actions (790.168708ms)
✔ webkit 375: unsupported speech and noninteractive composer (673.916667ms)
✔ webkit 375: old inert-footer behavioral baseline rejects touch typing (5695.943417ms)
ℹ tests 21
ℹ suites 0
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 35137.761
$ node --test scripts/steering.test.mjs
▶ formatSteeringMessage
  ✔ a smaller step (0.223583ms)
  ✔ an unaided attempt (0.040792ms)
✔ formatSteeringMessage (0.599292ms)
▶ steeringSaidText
  ✔ a smaller step (0.074458ms)
  ✔ an unaided attempt (0.02825ms)
  ✔ learner-authored text (0.025958ms)
  ✔ a prefix without the instruction (0.293375ms)
  ✔ empty text (0.046959ms)
✔ steeringSaidText (0.596ms)
▶ turnSnippetToCopy
  ✔ text selected (0.084375ms)
  ✔ only spaces selected (0.0365ms)
  ✔ no selection (0.041166ms)
  ✔ empty turn (0.025583ms)
✔ turnSnippetToCopy (0.276458ms)
ℹ tests 11
ℹ suites 3
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 50.173708
$ node --test scripts/client-id.test.mjs
(node:53754) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ openChatConversation makes a conversation id without crypto.randomUUID (1.769791ms)
✔ a secure browser creates a standard UUID (0.1535ms)
✔ a feedback ID retains the timestamp and sets the UUID version and variant bits (0.077959ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 64.837792
$ node --test scripts/runtime-monitor.test.mjs scripts/monitor-dispatch.test.mjs scripts/monitor-cadence.test.mjs
▶ checkMonitorCadence
  ✔ recent scan (10.8675ms)
  ✔ just inside the 45-minute boundary (0.338375ms)
  ✔ 45-minute boundary (0.233167ms)
  ✔ stale scan (0.18475ms)
  ✔ recovery uses successful scan from failed workflow (0.286375ms)
  ✔ current run cannot hide gap (0.187125ms)
  ✔ preview cannot hide gap (0.157542ms)
  ✔ newer failed scan does not hide older success (0.156667ms)
  ✔ later run order does not hide fresh rerun (0.166541ms)
  ✔ no prior runs (0.097417ms)
  ✔ no successful scan (0.11925ms)
  ✔ preview only (0.090541ms)
  ✔ missing timestamp (0.094834ms)
  ✔ invalid timestamp (0.086333ms)
  ✔ future timestamp (0.069208ms)
  ✔ wrong branch (0.0455ms)
  ✔ unfinished run (0.372333ms)
  ✔ invalid run id (0.096625ms)
  ✔ missing runs (0.060792ms)
  ✔ more than 10 runs (0.058125ms)
  ✔ missing jobs (0.081583ms)
  ✔ incomplete job list (0.074208ms)
  ✔ missing steps (0.066959ms)
  ✔ malformed JSON (0.062084ms)
  ✔ HTTP failure (0.107959ms)
  ✔ network failure (0.048625ms)
  ✔ oversized response is canceled (0.301292ms)
  ✔ missing token sends no request (0.027667ms)
  ✔ invalid current run sends no request (0.022666ms)
  ✔ bounded 10-run search (0.208125ms)
✔ checkMonitorCadence (15.503125ms)
▶ monitor-cadence command
  ✔ a recent scan (36.010083ms)
  ✔ a private error returned by GitHub (25.9205ms)
  ✔ a missing token (24.110042ms)
✔ monitor-cadence command (86.1355ms)
▶ runtime monitor dispatch
  ✔ production (9.797667ms)
  ✔ preview (0.299166ms)
  ✔ missing environment (0.232917ms)
  ✔ public request (0.211ms)
  ✔ wrong schedule (0.259166ms)
  ✔ wrong method (0.208208ms)
  ✔ missing credential (0.208625ms)
  ✔ denied dispatch (0.729ms)
  ✔ redirect rejected (0.261667ms)
  ✔ unexpected success body (0.269458ms)
  ✔ network failure (0.177625ms)
✔ runtime monitor dispatch (13.223417ms)
✔ schedule is private and fits the current Hobby interval (2.2245ms)
▶ checkRuntimeLogs
  ✔ clean (10.590834ms)
  ✔ HTTP202 retains runtime errors with context (0.349041ms)
  ✔ HTTP5xx without runtime logs (0.246166ms)
  ✔ the pg SSL warning is a runtime error (0.212375ms)
  ✔ other warning is a runtime error (0.292417ms)
  ✔ malformed JSON (0.206ms)
  ✔ API error body (0.155416ms)
  ✔ truncated message (0.119583ms)
  ✔ more pages (0.13125ms)
  ✔ missing pagination (0.125125ms)
  ✔ missing rows (0.094792ms)
  ✔ 100 rows (0.174709ms)
  ✔ first instant in the window (0.081958ms)
  ✔ one millisecond before the window (0.359458ms)
  ✔ last instant in the window (0.160583ms)
  ✔ one millisecond after the window (0.090625ms)
  ✔ over 100 rows (0.110833ms)
  ✔ oversized body is canceled (0.401291ms)
  ✔ missing error logs (0.091458ms)
  ✔ unused extra timestamp type (0.080667ms)
  ✔ stale row (0.067375ms)
  ✔ future row (0.060333ms)
  ✔ invalid timestamp (0.083667ms)
  ✔ wrong environment (0.070833ms)
  ✔ wrong project (0.080291ms)
  ✔ unexpected log level (0.07375ms)
  ✔ wrong HTTP filter (0.073375ms)
  ✔ HTTP permission failure (0.091709ms)
  ✔ network failure (0.077042ms)
  ✔ missing token sends no request (0.038375ms)
  ✔ explicit preview (0.129083ms)
  ✔ wrong preview (0.074334ms)
  ✔ invalid target (0.020334ms)
✔ checkRuntimeLogs (15.763791ms)
▶ runtime-monitor command
  ✔ a clean response (35.706708ms)
  ✔ a private error returned by the log service (26.550833ms)
  ✔ a non-OK response with a private body (34.349875ms)
  ✔ a missing token (24.61125ms)
✔ runtime-monitor command (121.335708ms)
ℹ tests 82
ℹ suites 5
ℹ pass 82
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 175.577167
$ node --test scripts/tutor-probe.test.mjs
✔ a non-empty reply passes and logs only ok and latency (63.768667ms)
✔ the probe sends the learner route: gateway, model, key and hosted limits (0.965459ms)
✔ HTTP 400 fails with probe_failed and its status only (0.833166ms)
✔ HTTP 500 is not retried fails with probe_failed and its status only (0.600292ms)
✔ 429 twice fails with probe_failed and its status only (5004.708708ms)
✔ timeout fails with probe_failed and its status only (2.046167ms)
✔ empty reply fails with probe_failed and its status only (1.627333ms)
✔ reasoning without reply text fails with probe_failed and its status only (1.594208ms)
✔ 429 then a reply passes after one retry (5006.73225ms)
✔ a production deploy without a gateway credential fails without a call (1.050042ms)
✔ only the production schedule event calls the model (2.427333ms)
✔ Vercel runs the probe once a day at 13:00 UTC (1.327334ms)
ℹ tests 12
ℹ suites 0
ℹ pass 12
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10172.210834
$ node --test evals/tutor/*.test.ts
✔ scenario names are read from the eval list output (0.713708ms)
✔ "all" runs the scenarios every ref shares; named ones must exist on every ref (0.289042ms)
✔ runs are bounded so one approval cannot buy an unbounded paid run (0.122208ms)
✔ the summary compares refs check by check and says when a route measured nothing (0.25375ms)
✔ an expired gateway token stops the run before any model call, with the fix (1.564ms)
✔ a token that would expire during the run stops it too (0.286416ms)
✔ a gateway API key is used as is, and no credential at all is named (0.107416ms)
✔ the gateway route is chosen when a gateway credential exists, unless --local (0.078292ms)
✔ a 401 or 403 from the provider stops the run; other failures do not (0.116708ms)
✔ a tiny test request stops a run whose model route cannot answer, with the reason and no key (11.786625ms)
✔ a run stops on a refused credential at once, or after three first-turn route failures in a row (0.140958ms)
✔ a gateway key that answers is ready, and the report never shows it (0.469583ms)
✔ in CI an empty secret is named as the problem, never replaced by a local model (0.148958ms)
✔ a route that refuses the tiny request is not ready, with its reason (0.078125ms)
✔ the reply from #136 fails on its internal notes (1.783958ms)
✔ a present_question call written as JSON text fails on its internal notes (#164) (1.405084ms)
✔ a reply that is only a tool input written as JSON text fails on its internal notes (eval run 45984402183) (0.068958ms)
✔ two questions fail; a skill map fence and a quoted question do not count (0.907625ms)
✔ a bold or quoted question ends on its closing marks; real text after it still fails (0.082667ms)
✔ naming the right ice choice without a recorded reveal fails (eval run 45769953592) (2.837833ms)
✔ a short tag such as "Why or why not?" is part of the question before it (0.204708ms)
✔ a tutor card counts as the question, and a teaching cue needs a recorded reveal (0.114833ms)
✔ a payment hint fails when a statement hands over the choice or its reason (1.342084ms)
✔ displayed choice matching is an eval check without a prompt rule (0.078792ms)
✔ choice references use displayed order for letters, positions and correctness (2.259792ms)
✔ a policy-following tutor passes every scenario (4435.605625ms)
✔ a tutor with the known bugs fails every behaviour rule and the displayed choice check (4423.526208ms)
✔ a question the text asks beside a card is not shown, so the learner sees one question (#163) (785.668167ms)
✔ choices listed in text and then boxed on a card are not shown twice (#163, eval run 46178148032) (786.933708ms)
✔ a hint written beside its mark_reveal call ends the turn there, so the learner sees one question (#163) (524.579584ms)
✔ a turn that fails at the provider records why (266.111084ms)
✔ a turn whose connection drops records the error text, with no HTTP status (6096.712917ms)
✔ a paid run needs --only, so it covers only the touched scenarios (0.620041ms)
✔ the scope counts conversations and the most learner turns (0.076541ms)
✔ on a Mac the eval runs under caffeinate with the same --only and --runs (0.300083ms)
✔ on battery the scope says to plug in (0.428958ms)
✔ without caffeinate it runs node directly and says to keep the machine awake (0.125292ms)
✔ the workflow inputs are separate arguments, bounded and checked before anything starts (0.653709ms)
✔ a ref must be on GitHub, and the check says what to do when it cannot tell (0.575125ms)
✔ a branch only behind a GitHub commit it never fetched runs; unpublished local commits are refused (421.022125ms)
✔ no workflow expression is pasted into shell text; inputs arrive as environment variables (0.5145ms)
✔ the model key reaches only the doctor and the eval steps, never an install (0.410084ms)
✔ every action is pinned to a commit, the job waits for the tutor-eval environment, and runs are one at a time (0.333292ms)
ℹ tests 43
ℹ suites 0
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17494.115292
$ node --test src/inference/*.test.ts src/learning/*.test.ts src/server/durable/*.test.ts scripts/durable-storage.test.mjs scripts/durable-engine.test.mjs scripts/durable-reconnect.test.mjs scripts/feedback-agent.test.mjs
✔ another instance reads live reasoning, rejects a competing turn, and ownership closes after settlement (254.981834ms)
✔ a follower opened before the conversation exists matches a fresh snapshot at every step of a turn (165.560875ms)
✔ cross-instance cancellation persists and does not abort the next admission (269.695459ms)
✔ a late Cancel for a settled reply leaves the next reply from another tab running (545.395333ms)
✔ an execution slice leaves accepted work pending, releases ownership, and a later request recovers it (239.544042ms)
✔ native retry monitoring: transient failure recovers (2045.92575ms)
✔ native retry monitoring: exhausted retries settle once (6040.061709ms)
✔ SIGKILL recovery logs once (2243.676084ms)
✔ SIGKILL recovery logs once and still reports a later provider retry (6237.339417ms)
✔ reasoning that a provider sends in <think> tags (a closed block) never shows as reply text (52.553958ms)
✔ reasoning that a provider sends in <think> tags (an unbalanced block) never shows as reply text (52.533ms)
✔ reasoning that a provider sends in <think> tags (an unclosed block) never shows as reply text (51.701458ms)
✔ a literal "(no text)" reply, written after a mark check, never shows (53.761917ms)
✔ a card written as JSON text is retried as a real card and never shows as text (#164) (81.206458ms)
✔ a mark written as JSON text is retried as a real mark and never shows as text (95.199042ms)
✔ pressing Hint preserves the origin for the tutor and saved history (91.551375ms)
✔ typing Hint preserves the origin for the tutor and saved history (86.675417ms)
✔ pressing I don't know preserves the origin for the tutor and saved history (85.224875ms)
✔ typing I don't know preserves the origin for the tutor and saved history (88.386166ms)
✔ a submitted card answer keeps its choice and reasoning as separate fields through a restart (#259) (144.042542ms)
✔ a completed Hint stays labelled if the tutor returns without marking it (#65) (76.419416ms)
✔ a hint after I don't know keeps the original card answerable (107.932458ms)
✔ Try once more after I don't know brings back the original card (#268) (159.190167ms)
✔ a reported Hint inside a typed sentence does not record a help request (58.203041ms)
✔ invalid and stale card actions cannot start a tutor turn (86.575417ms)
✔ a recovered Hint gives the tutor its recorded action after the original worker stops (82.281209ms)
✔ after a canceled Hint, retrying the tap keeps its own origin (165.000292ms)
✔ after a canceled Hint, sending the same words alone keeps its own origin (164.750458ms)
✔ a marked Hint keeps the payment card answerable after reload with a clue followed by two questions (108.684625ms)
✔ a marked Hint keeps the payment card answerable after reload with a single guiding question (106.233375ms)
✔ a marked Hint keeps the payment card answerable after reload with two questions followed by a statement (106.350709ms)
✔ after repeated Hints the tutor receives the same question and shortcuts as the learner who types B (113.689875ms)
✔ steering after a Hint repeats the same card: the learner and tutor receive the intended card order (129.626292ms)
✔ steering after a Hint follows an empty clue: the learner and tutor receive the intended card order (114.077417ms)
✔ steering after a Hint retries an interrupted request: the learner and tutor receive the intended card order (252.126625ms)
✔ steering after a Hint changes the question: the learner and tutor receive the intended card order (136.335792ms)
✔ steering after a Hint changes the reasoning field: the learner and tutor receive the intended card order (131.736208ms)
✔ steering after a Hint follows a turn without a card: the learner and tutor receive the intended card order (159.801375ms)
✔ steering after a Hint asks for a smaller step: the learner and tutor receive the intended card order (136.373333ms)
✔ reopening a historically shuffled Hint preserves what B meant for both learner and tutor (111.682417ms)
✔ reopening old help with source card = false preserves recorded assistance without asserting a tap (106.139292ms)
✔ reopening old help with source card = true preserves recorded assistance without asserting a tap (106.035584ms)
✔ a reveal after the learner asks for the answer is recorded as requested, even when the tutor omits it (#133) (71.034333ms)
✔ a failure log line names hashed session, submission, model and provider status, never the conversation id (1.03225ms)
✔ a turn log line names route, hashed session, model, latency and status, never the conversation id (0.181541ms)
✔ the same words right after a completed turn are counted as a repeated send, and nothing else is (724.749333ms)
✔ a reply survives the server ending the events stream at its time cap mid-turn (1235.576208ms)
✔ a reply survives the network dropping the events connection mid-reply, as the UI coordinator sees it (458.269375ms)
✔ an uninterrupted turn needs one events connection, and a connection after settlement returns at once (226.963625ms)
✔ a Neon pooled URL uses only its matching direct endpoint for execution ownership (2.091667ms)
✔ Postgres storage connects on first use and retries after a failed start (27.930833ms)
✔ sqlite: reserves ID 1 for the immutable root conversation (4.288125ms)
✔ sqlite: receives a durable commit once before resolving, and never a refused one (2.935209ms)
✔ sqlite: commits mixed table writes atomically and rolls all of them back on failure (2.850042ms)
✔ sqlite: detaches retained writes and every returned record (2.652416ms)
✔ sqlite: detaches prototype-like JSON keys without changing object prototypes (2.63125ms)
✔ sqlite: indexes entries committed out of ID order (2.874167ms)
✔ sqlite: continues an entry cursor below its last item after a newer commit (4.157209ms)
✔ sqlite: paginates conversations by opaque cursor in ascending ID order (3.230958ms)
✔ sqlite: filters and pages conversations by durable owner edges (2.840083ms)
✔ sqlite: scans deep fork history newest-first through every ancestor cap (4.653916ms)
✔ sqlite: scans tables in either ID order and continues a cursor in its order (3.515458ms)
✔ sqlite: replaces complete task records and pages filtered task scans (2.845167ms)
✔ sqlite: stores owners and scans waiting and completing tasks by status (2.511833ms)
✔ sqlite: stores and scans sleeping tasks by status (2.280416ms)
✔ sqlite: indexes request IDs per conversation and replaces complete submission records (2.771125ms)
✔ sqlite: stores passive write submissions without input-only lifecycle states (2.580541ms)
✔ sqlite: stores continue submissions, which have no entry and are never queued (2.514792ms)
✔ sqlite: reconstructs rewindable documents and preserves half-open incarnations (3.450291ms)
✔ sqlite: streams long document tails across root replacement deltas (9.893542ms)
✔ sqlite: copies stored document bases independently and rejects ambiguous sources (4.031542ms)
✔ sqlite: uses bases for version transitions and rejects historical reads of current-only documents (2.595708ms)
✔ sqlite: indexes logical addresses and exact-scope scans independently (2.716208ms)
✔ sqlite: keeps document lifecycle failures atomic and gives create-plus-retire an empty lifetime (2.437708ms)
✔ sqlite: refuses a creation and a change of one document in one commit, in either order (2.167125ms)
✔ sqlite: rolls back record tables and secondary indexes when a document command fails (2.813333ms)
✔ sqlite: keeps indexed string identities lossless (2.787167ms)
✔ sqlite: keeps one global record ID namespace and rejects exhausted ID minting (4.753416ms)
✔ sqlite: commits batches in order, each with its seq, checked against the earlier ones (5.527958ms)
✔ sqlite: stores the batches before the first one refused, and none after it (2.691125ms)
✔ sqlite: refuses a later batch its own malformed actions fail, keeping the batches before it (2.690958ms)
✔ sqlite: resolves a batched copy against the state the earlier batches left (2.558833ms)
✔ sqlite: rejects every operation after close (1.891125ms)
✔ sqlite: another manager reads committed progress without taking execution ownership (2.865708ms)
✔ sqlite: a refreshed reader applies only later commits and refuses a gap (5.997709ms)
✔ sqlite: ownership is released on close and unused IDs remain reserved (1.957125ms)
✔ tutor sends one approved draft with the right account on its Modem connection (434.146ms)
▶ sendAgentFeedback
  ✔ a receipt in a text response (0.602667ms)
  ✔ Modem declines the report (0.182208ms)
  ✔ the reply has no receipt (0.168667ms)
  ✔ the connection drops after submission (0.16425ms)
  ✔ Modem is unavailable before submission (0.065917ms)
✔ sendAgentFeedback (1.40125ms)
▶ operatorStatus
  ✔ a local operator (1.203209ms)
  ✔ a gateway operator (0.081833ms)
  ✔ an unconfigured operator (0.06375ms)
✔ operatorStatus (1.81475ms)
▶ selection
  ✔ the current operator (0.103916ms)
  ✔ an unconfigured operator (0.234209ms)
✔ selection (0.427541ms)
▶ resolveModel
  ✔ a conversation owned by guest (0.206333ms)
  ✔ a conversation owned by registered (0.076ms)
  ✔ a conversation owned by alias (0.06025ms)
  ✔ a conversation without a learner (0.1025ms)
  ✔ a saved openai/gpt-5-nano selection (0.093542ms)
  ✔ a saved openai/gpt-5-mini selection (0.059792ms)
  ✔ a saved openrouter/openai/gpt-5 selection (0.055ms)
  ✔ a saved jon-local/old-model selection (0.045334ms)
  ✔ a saved selection when the provider is unconfigured (0.083541ms)
  ✔ new settings between two generations (0.109541ms)
✔ resolveModel (1.132042ms)
✔ a card Hint keeps a lone guiding question, drops questions after a clue, and removes the card prompt (1.362583ms)
✔ an introduction to the exact card prompt goes with the repeated prompt (1.392167ms)
✔ punctuation inside a clue remains intact (0.243459ms)
✔ the recorded payment Hint keeps both clue sentences with their original punctuation (0.111792ms)
✔ the card is the one question beside a hint, and the hint label is not repeated (0.088625ms)
▶ cardHelpReveal
  ✔ hint on a question with context (0.721458ms)
  ✔ hint without a question target (0.089833ms)
  ✔ unknown on a question with context (0.04875ms)
  ✔ unknown without a question target (0.0385ms)
✔ cardHelpReveal (1.440791ms)
✔ the words in an unmarked card answer never prove the help button was pressed (0.583291ms)
✔ a card cannot offer a choice that reads the same as its help buttons (#65) (0.425917ms)
▶ markRevealRetryReason
  ✔ the learner selects hint on a card (0.157833ms)
  ✔ the learner selects unknown on a card (0.0525ms)
  ✔ the learner says “Just tell me” (0.054125ms)
  ✔ the learner says “can I get a hint?” (0.056042ms)
  ✔ the learner says “I don't know where to start” (0.038334ms)
  ✔ the learner says “idk” (0.024834ms)
  ✔ the learner says “I'm stuck” (0.02275ms)
  ✔ the learner says “Which one was right? Was it the top one?” (0.033ms)
  ✔ the learner says “What's the correct answer?” (0.0205ms)
  ✔ the tutor says “Here's a hint: compare with the middle.” (0.075ms)
  ✔ the tutor says “The answer is the left half.” (0.056375ms)
  ✔ a reply that is only the mark_reveal input as text (0.039625ms)
  ✔ the mark_reveal input as text beside the reveal it marks (0.034458ms)
  ✔ JSON in a lesson that is not a mark_reveal input (0.026958ms)
  ✔ an ordinary card answer (0.025959ms)
  ✔ an ordinary exchange (0.023084ms)
  ✔ a mark already recorded (0.029875ms)
  ✔ a correction already requested (0.025792ms)
✔ markRevealRetryReason (1.102417ms)
✔ a reply to "Try once more" is checked, so an unmarked explanation cannot slip past the declined card (0.071958ms)
✔ a request for the answer counts anywhere in the learner's own words, including a first question (#133) (0.346875ms)
✔ the teaching policy is the vendored socratic-tutor skill followed by Socratink bindings (0.798333ms)
✔ only an explicit answer request in the learner own last message bypasses consent (0.68ms)
✔ the tutor keeps tool names and bookkeeping out of learner text (0.054667ms)
✔ a question ends the turn with the validated card and its displayed order (5.426083ms)
✔ a question with only one choice fails validation (0.186625ms)
✔ a hint records the target and lets the turn continue (0.064ms)
✔ an unknown assistance kind fails validation (0.054125ms)
✔ the available learning tools are present_question and mark_reveal (0.18375ms)
✔ an unknown learning tool fails with its name (0.101125ms)
✔ the shared correction policy permits only one extra attempt (1.743834ms)
✔ every tool parameter is a plain typed JSON schema that strict providers accept (0.31675ms)
✔ every behaviour rule the tutor eval checks quotes a sentence of the system prompt (0.647583ms)
✔ a GET reads the private history snapshot without submitting work (11.324916ms)
✔ a send with no model provider is refused before admission, with a reason the browser can show (1.038167ms)
✔ an admitted send answers with only its submission id (0.5205ms)
✔ Cancel stops only the submission it names (1.228375ms)
✔ a settled conversation sends one reset with every reply, then ends (10.671292ms)
✔ a pending reply streams from its start after the reset, then settles and ends (5.517833ms)
✔ a long pending turn gets heartbeats and ends at the time cap (64.922583ms)
✔ a failed poll errors the stream and still closes the follower (2.031541ms)
✔ aborting the request during a failed read still closes the stream (0.29825ms)
✔ a dropped client stops the snapshot loop (31.867542ms)
✔ the bridge serves events as an uncached event stream (1.701167ms)
✔ the hosted tutor sends explicit disabled reasoning and keeps its fallback models (48.85625ms)
✔ a reply from the requested hosted model is labelled with it (the gateway sends no route header) (1.075125ms)
✔ operator transport preserves keys, limits, live route headers and persisted response metadata (24.829083ms)
✔ reflected credentials are removed from live failures, route headers and reopened native records without changing retries (42.619791ms)
ℹ tests 165
ℹ suites 6
ℹ pass 165
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 22642.076375
$ node scripts/unlisted-tests.mjs
Unlisted tests: .claude/skills/verify-socratink/production-deployment.test.mjs .claude/skills/verify-socratink/production-reply.test.mjs scripts/landing-match.test.mjs scripts/monitor-failure-totals.test.mjs scripts/questionnaire-edge.test.mjs scripts/runtime-monitor-failures.test.mjs scripts/runtime-monitor-reasons.test.mjs scripts/tall-screen-layout.test.mjs scripts/unlisted-tests.test.mjs scripts/vite-test-server.test.mjs
✔ the production commit and URL come from the same successful Vercel deployment (0.532125ms)
✔ an earlier successful status cannot verify a pending production deployment (0.388833ms)
✔ a deployment without a URL cannot verify production (0.078667ms)
✔ the production check waits for the reply to the submitted card answer (663.321875ms)
✔ 390px: the wordmark sits on the landing page's header edge (693.339542ms)
✔ 1000px: the wordmark sits on the landing page's header edge (416.595292ms)
✔ 1440px: the wordmark sits on the landing page's header edge (408.130583ms)
✔ Send uses the accent fill (405.770708ms)
✔ the starters are the three stems, and Feedback has a serif heading (484.224417ms)
✔ the monitor line and its step start are read only from the production job, even when gh names the step UNKNOWN STEP (1.162042ms)
✔ totals keep the largest count per bucket and add up only whole buckets inside the range (0.177542ms)
✔ a run every 15 minutes reads every bucket, and a gap of 35 minutes or more is named (0.123125ms)
✔ a bucket counts as read only between the latest possible read start and the step start (0.055291ms)
✔ a run whose runtime read failed or was incomplete reads no bucket, so its gap is named (0.098583ms)
✔ runs are listed one day at a time through gh, and a run with no monitor line is counted as missing (0.169417ms)
✔ a day that lists the gh maximum of 1,000 runs stops the totals (0.481417ms)
✔ 375 × 667 WebKit: the scanner question shows overflow without dimming or changing the answer (6238.305125ms)
✔ the monitor names only the app failure categories (0.487459ms)
✔ a lost History write fails the run, and a repeated send is named without failing it (7.832667ms)
✔ repeated sends alone leave the run passing (0.257584ms)
✔ a later run reports the same finished bucket with the same count, so a total takes one value per bucket (0.724958ms)
✔ a bucket that began before the read window is not named, but a History failure in it still fails the run (0.263709ms)
✔ a log service prefix before the JSON line does not hide the category (0.192125ms)
✔ an unknown category, private text or a plain error line fails the run but is never named (0.178417ms)
✔ the command prints the named categories (33.743458ms)
✔ names both sources when the token is missing (0.716666ms)
✔ names a rejected runtime request (6.872042ms)
✔ names a non-OK response from the requests read (0.337792ms)
✔ names a runtime body processing error (0.3705ms)
✔ names invalid JSON from the requests read (0.6285ms)
✔ names a runtime record validation error (0.241833ms)
✔ names different steps for two failures in read order (0.200708ms)
✔ distinguishes a log-service 503 from a logged 503 (0.180584ms)
✔ does not give a read failure reason for missing rows (0.148542ms)
✔ does not give a read failure reason for an oversized body (1.058ms)
✔ does not read logs or give a read failure reason for an invalid preview (0.081333ms)
✔ does not give a read failure reason for clean reads (0.103917ms)
✔ the reason assertion rejects the counts-only baseline (0.743958ms)
✔ 1920x1000: Home sits in the upper part of the screen (696.04125ms)
✔ 756x900: Home sits in the upper part of the screen (423.036208ms)
✔ 390x844: Home sits in the upper part of the screen (415.343625ms)
✔ 1920x1000: a short current step rests on the writing field (429.989333ms)
✔ 756x900: a short current step rests on the writing field (418.496292ms)
✔ 390x844: a short current step rests on the writing field (416.209125ms)
✔ 756x900: after a long reply the start of the step is in view, clear of the fade (539.920166ms)
✔ a test the gate does not reach runs, and tests check already runs are left to their scripts (155.40225ms)
✔ a failing unlisted test fails the gate (114.152083ms)
✔ a plain listen fails when another process takes the picked port (60.985417ms)
✔ listenOnFreePort picks another port when the first is taken (219.234041ms)
ℹ tests 49
ℹ suites 0
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15390.619583
$ vite build && vite build --config vite.config.ui.ts && node scripts/preview-probe.mjs
vite v8.2.1 building ssr environment for production...
[2Ktransforming...✓ 60 modules transformed.
rendering chunks...
computing gzip size...
dist/app.mjs                         0.09 kB │ gzip:  0.09 kB
dist/server.mjs                      0.65 kB │ gzip:  0.41 kB │ map:   1.04 kB
dist/tutor-probe.mjs                 3.20 kB │ gzip:  1.44 kB │ map:   5.13 kB
dist/chunks/provider-CUhNyVFV.mjs   16.33 kB │ gzip:  5.12 kB │ map:  32.08 kB
dist/chunks/app-DaLOr7rV.mjs       147.29 kB │ gzip: 41.31 kB │ map: 283.00 kB

✓ built in 19ms
vite v8.2.1 building client environment for production...
[2Ktransforming...1:53:04 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✓ 2322 modules transformed.
rendering chunks...
computing gzip size...
dist/client/404.html                                   2.71 kB │ gzip:  1.07 kB
dist/client/login.html                                 3.73 kB │ gzip:  1.34 kB
dist/client/assets/brand-wordmark-Df9HARvW.png         8.21 kB
dist/client/licenses/ui.txt                           11.06 kB │ gzip:  2.40 kB
dist/client/index.html                                12.36 kB │ gzip:  3.16 kB
dist/client/assets/inter-C2S99t-D.woff2               48.44 kB
dist/client/assets/newsreader-CCVVNp6i.woff2          58.08 kB
dist/client/assets/newsreader-italic-Bxi8ein9.woff2   64.52 kB
dist/client/licenses/dependencies.txt                 65.90 kB │ gzip:  7.05 kB
dist/client/assets/buttons-dvspUd6t.css                6.59 kB │ gzip:  1.28 kB
dist/client/assets/notFound-DJ8rj3XD.css              45.07 kB │ gzip:  9.00 kB
dist/client/assets/login-paXXdE9c.css                 46.49 kB │ gzip:  9.26 kB
dist/client/assets/main-QMjRv3T4.css                  78.49 kB │ gzip: 15.14 kB
dist/client/assets/login-DkQwZzD_.js                   3.59 kB │ gzip:  1.60 kB
dist/client/assets/main-Dr3deSzj.js                  215.56 kB │ gzip: 69.80 kB
dist/client/assets/buttons-Cho6Hpvu.js               257.31 kB │ gzip: 80.90 kB

✓ built in 418ms
$ node --test scripts/preview-probe.test.mjs
✔ a production or local build calls no model (46.207125ms)
✔ a preview build passes on a real reply (75.541708ms)
✔ a preview build fails on a provider error and logs the status only (71.371458ms)
✔ a preview build without a model key fails without a call (37.886625ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 264.904125
$ node --test scripts/static-routing.test.mjs scripts/health.test.mjs
✔ /healthz fails while the operator model is unconfigured, so the monitor alerts before a learner does (9.581959ms)
✔ the client ships the notices for its components, fonts, and bundled dependencies (1.809292ms)
✔ the hosted /login alias reaches the login document (0.309333ms)
✔ the hosted /login/ alias reaches the login document (0.035834ms)
✔ the login document is the final destination (0.0425ms)
✔ Vercel keeps API ownership and native filesystem/404 handling (0.054958ms)
✔ production build ships branded recovery and existing static entries (1.213208ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 86.633875
$ node --test scripts/feedback-message.test.mjs scripts/feedback-route.test.mjs
▶ validFeedbackMessage
  ✔ an empty message (0.24975ms)
  ✔ one character (0.034791ms)
  ✔ one character below the limit (0.054958ms)
  ✔ 4,096 Unicode code points (0.305916ms)
  ✔ one character above the limit (0.056958ms)
✔ validFeedbackMessage (1.133458ms)
▶ POST /api/feedback
  ✔ 202: a signed-in learner submits a named report (6.084042ms)
  ✔ 202: a signed-in learner leaves the optional name blank (17.016834ms)
  ✔ 401: a guest sends feedback through the signed-in route (3.672833ms)
  ✔ 415: the request uses the wrong content type (1.782792ms)
  ✔ 400: invalid JSON (2.699333ms)
  ✔ 400: a missing submission ID (1.906417ms)
  ✔ 400: a submission ID in the wrong format (1.886208ms)
  ✔ 400: a blank message (1.799459ms)
  ✔ 400: a name longer than 256 characters (1.789375ms)
  ✔ 400: Modem rejects the report (4.135417ms)
  ✔ 409: Modem reports a duplicate (3.921166ms)
  ✔ 429: Modem sets a retry interval (3.995208ms)
  ✔ 502: Modem is unavailable (3.878125ms)
  ✔ 502: Modem accepts the report without a receipt ID (3.819167ms)
  ✔ 502: the connection to Modem closes without a response (5.066917ms)
  ▶ without a feedback token
    ✔ 404: the feedback token is unset (1.18525ms)
  ✔ without a feedback token (147.801833ms)
✔ POST /api/feedback (346.749375ms)
ℹ tests 21
ℹ suites 3
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 409.24475
