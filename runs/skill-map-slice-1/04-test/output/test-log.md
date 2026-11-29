
$ ["pnpm", "check"]
Already up to date
Done in 115ms using pnpm v11.1.1
$ pnpm check:file-size && pnpm check:structure && pnpm check:unused && pnpm check:types && pnpm test:chat-model && pnpm test:model-route && pnpm test:database-config && pnpm test:session && pnpm test:session-client && pnpm test:sign-in && pnpm test:auth-db && pnpm test:conversation-index && pnpm test:skill-map && pnpm test:guest-turns && pnpm test:oauth && pnpm test:questionnaire && pnpm test:present-question && pnpm test:reveal && pnpm test:reveal-ui && pnpm test:history && pnpm test:ask-before-reveal && pnpm test:conversation && pnpm test:chat-turns && pnpm test:live-reply && pnpm test:learner-text && pnpm test:sound-cues && pnpm test:menu && pnpm test:cross-tab && pnpm test:tool-card && pnpm test:thinking && pnpm test:chat-markdown && pnpm test:dictation && pnpm test:composer && pnpm test:steering && pnpm test:client-id && pnpm test:runtime-monitor && pnpm test:tutor-probe && pnpm test:tutor-eval && pnpm test:durable && pnpm test:unlisted && pnpm build && pnpm test:preview-probe && pnpm test:static-routing && pnpm test:feedback
$ node --test scripts/check-file-size.test.mjs && node scripts/check-file-size.mjs
▶ check-file-size command
  ✔ accepts source at or below the limit and ignores generated output (64.022458ms)
  ✔ reports oversized tracked and untracked source, including a last line without a newline (54.490583ms)
✔ check-file-size command (118.970917ms)
ℹ tests 2
ℹ suites 1
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 150.140459
File size check: 284 files within 1000 lines.
$ node --test scripts/check-structure.test.mjs && node scripts/check-structure.mjs
✔ postgres-setup-retries fails on the code behind #78 and #80 and names the fix (0.558458ms)
✔ postgres-setup-retries passes setup through setupOnce, SQLite-only stores and tests (0.535ms)
✔ learner-text-owner fails on each past leak fix written outside the owner and names the fix (0.194542ms)
✔ learner-text-owner passes the owner, prompts that say "no text", and tests (0.053167ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 32.708583
Structure check: 2 rule(s) hold across 122 files.
$ knip --no-progress
$ tsc --noEmit
$ node scripts/chat-model.test.mjs
▶ resolveChatModel
  ✔ local defaults (0.447125ms)
  ✔ blank local settings (0.040875ms)
  ✔ production outside Vercel (0.029083ms)
  ✔ local settings with surrounding spaces (0.038916ms)
  ✔ a local operator using a gateway URL (0.045208ms)
  ✔ a gateway key on Vercel (0.033166ms)
  ✔ a Vercel identity token (0.025792ms)
  ✔ a gateway key alongside local and identity credentials (0.05575ms)
  ✔ no hosted credential (0.056792ms)
  ✔ a local credential alone on Vercel (0.048625ms)
✔ resolveChatModel (1.529625ms)
ℹ tests 10
ℹ suites 1
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3.644542
$ node --test scripts/model-route.test.mjs
▶ routingFromHeaders
  ✔ provider Headers with a fallback trail (0.518ms)
  ✔ a mixed-case header in a plain object (0.057291ms)
  ✔ empty Headers (0.043417ms)
  ✔ a blank model name (0.047083ms)
  ✔ a model name with surrounding whitespace (0.036541ms)
  ✔ a percent-encoded model name (0.034959ms)
  ✔ a model name with a malformed escape (0.037375ms)
  ✔ a fallback-count header without a routed model (0.066084ms)
✔ routingFromHeaders (1.264833ms)
▶ parseFallbackAttempts
  ✔ an absent count (0.107834ms)
  ✔ zero (0.06725ms)
  ✔ one with surrounding whitespace (0.026541ms)
  ✔ a blank count (0.024458ms)
  ✔ a word (0.01875ms)
  ✔ a fractional count (0.021667ms)
  ✔ a negative count (0.015208ms)
  ✔ scientific notation (0.018708ms)
  ✔ a count with units (0.013292ms)
  ✔ one below the largest safe count (0.021542ms)
  ✔ the largest safe count (0.021208ms)
  ✔ the first unsafe count (0.011459ms)
  ✔ a twenty-digit count (0.010167ms)
✔ parseFallbackAttempts (0.529125ms)
▶ modelRouteFromMetadata
  ✔ absent metadata (0.072166ms)
  ✔ an array (0.015917ms)
  ✔ an empty record (0.021625ms)
  ✔ a requested model without a routed model (0.015334ms)
  ✔ a blank routed model (0.010958ms)
  ✔ a numeric model name (0.011125ms)
  ✔ a flat route with surrounding whitespace (0.021833ms)
  ✔ a nested route with a fallback (0.017834ms)
  ✔ conflicting nested and flat routes (0.021208ms)
  ✔ a non-record nested value (0.01425ms)
  ✔ a positive fractional count (0.01325ms)
  ✔ a zero fallback count (0.018417ms)
  ✔ a negative fallback count (0.012792ms)
  ✔ a fallback count below one (0.011917ms)
  ✔ a NaN fallback count (0.017958ms)
  ✔ an infinite fallback count (0.012084ms)
  ✔ a fallback count saved as text (0.014083ms)
✔ modelRouteFromMetadata (0.429916ms)
▶ modelRouteLabel
  ✔ an absent route (0.030167ms)
  ✔ a model with no fallbacks (0.017125ms)
  ✔ a model with one fallback (0.287875ms)
✔ modelRouteLabel (0.375291ms)
▶ modelRouteMetadata
  ✔ stores the route and its positive fallback count (0.052584ms)
  ✔ omits a zero count (0.021292ms)
✔ modelRouteMetadata (0.110583ms)
ℹ tests 43
ℹ suites 5
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 60.740875
$ node --test scripts/database-config.test.mjs
▶ resolveDatabaseTarget
  ✔ a local process without a database URL (0.485959ms)
  ✔ a blank local database URL (0.039459ms)
  ✔ a configured Postgres database (0.072792ms)
  ✔ a database URL with surrounding whitespace (0.045959ms)
  ✔ a configured production database (0.030333ms)
  ✔ a configured Vercel database (0.026291ms)
  ✔ a database URL that already names verify-full (0.064625ms)
  ✔ a database URL that opts into libpq semantics (0.079833ms)
  ✔ names verify-full for sslmode=prefer, which pg already treats as verify-full (0.143167ms)
  ✔ names verify-full for sslmode=require, which pg already treats as verify-full (0.070292ms)
  ✔ names verify-full for sslmode=verify-ca, which pg already treats as verify-full (0.046625ms)
  ✔ production without a database URL (0.169042ms)
  ✔ Vercel without a database URL (0.02825ms)
  ✔ a blank hosted database URL (0.03125ms)
✔ resolveDatabaseTarget (2.097292ms)
ℹ tests 14
ℹ suites 1
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 48.90175
$ node --test scripts/session.test.mjs
✔ fails closed in production or Vercel when SESSION_SECRET is missing (0.402542ms)
✔ uses SESSION_SECRET when configured and a local secret otherwise (0.052667ms)
✔ conversation ids are userId:nonce and reject foreign prefixes (0.08725ms)
✔ conversation ids honor aliases and ignore malformed alias entries (0.055792ms)
✔ rate limiter uses the injected clock and counter (0.065459ms)
✔ chat routes reject a foreign conversation id with 403 (12.706875ms)
✔ chat routes rate-limit a session with a fake clock (1.362583ms)
✔ signed session cookie is HttpOnly and named socratink-session (0.490375ms)
✔ session cookie payload is a versioned userId plus random nonce (0.112292ms)
✔ minted guest cookie carries a guest payload and reuses the session id (0.69325ms)
✔ privilege change kills the previous cookie bytes and keeps the owned id (1.82025ms)
✔ signed and Chat admission each consume exactly one shared allowance (0.699042ms)
✔ secure cookies follow only the hosted security environment (0.052541ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 81.145709
$ node --test scripts/session-client.test.mjs
✔ loadAuthProviders returns server flags and fails closed without providers (8.86575ms)
✔ readOrCreateSession mints a guest session when none exists (0.612958ms)
✔ loginErrorCopy explains known OAuth failures and ignores unknown codes (0.049041ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57.513459
$ node --test scripts/sign-in-return.test.mjs scripts/login-provider-focus.test.mjs
✔ chromium light forced-colors=none: keyboard mark transfers and pointer clears it (3805.01625ms)
✔ chromium light forced-colors=active: keyboard mark transfers and pointer clears it (3514.611666ms)
✔ chromium dark forced-colors=none: keyboard mark transfers and pointer clears it (3449.664ms)
✔ chromium dark forced-colors=active: keyboard mark transfers and pointer clears it (3518.133333ms)
✔ chromium: fresh pointer visits and Enter preserve provider destinations (6466.683ms)
✔ chromium: a single enabled provider keeps a keyboard mark (611.782042ms)
✔ chromium: the same pixel assertion rejects the frozen no-mark baseline (337.989542ms)
✔ webkit light forced-colors=none: keyboard mark transfers and pointer clears it (3245.19775ms)
✔ webkit light forced-colors=active: keyboard mark transfers and pointer clears it (3086.444209ms)
✔ webkit dark forced-colors=none: keyboard mark transfers and pointer clears it (3087.273333ms)
✔ webkit dark forced-colors=active: keyboard mark transfers and pointer clears it (3079.8425ms)
✔ webkit: fresh pointer visits and Enter preserve provider destinations (6894.353667ms)
✔ webkit: a single enabled provider keeps a keyboard mark (810.153542ms)
✔ webkit: the same pixel assertion rejects the frozen no-mark baseline (303.286083ms)
9:18:19 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ guest return preserves saved conversation and session at 390px (1097.851625ms)
✔ guest return preserves saved conversation and session at 1280px (444.616333ms)
✔ a completed sign-in returns the unsent message once (628.322625ms)
✔ sign-in controls fit phone and desktop with enlarged text in both themes (855.166042ms)
✔ provider availability and OAuth start destinations stay unchanged (423.020042ms)
✔ 404 keeps destinations and uses Sign in, including without JavaScript (77.120458ms)
✔ known OAuth errors keep actionable feedback and unknown codes stay quiet (221.2115ms)
✔ original page rejects the reason, guest return and provider-label assertions independently (444.594584ms)
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 42435.274709
$ node --test scripts/auth-db.test.mjs
▶ resolveAuthConfig
  ✔ no providers (0.361625ms)
  ✔ a Google ID without a secret (0.04025ms)
  ✔ a GitHub secret without an ID (0.0275ms)
  ✔ a blank provider ID (0.025708ms)
  ✔ Google only (0.195125ms)
  ✔ GitHub with a custom redirect (0.050042ms)
  ✔ both providers (0.035667ms)
  ✔ spaces around the credentials (0.035958ms)
  ✔ a redirect with a trailing slash (0.047833ms)
  ✔ the hosted redirect on Vercel (0.064958ms)
  ✔ a local redirect to app.socratink.ai (0.165166ms)
  ✔ a local redirect to www.socratink.ai (0.042917ms)
  ✔ a local redirect to socratink.ai (0.035667ms)
✔ resolveAuthConfig (1.623333ms)
▶ resolveAuthStoreTarget
  ✔ a configured Postgres store (0.097417ms)
  ✔ the local auth database (0.025583ms)
  ✔ a missing hosted database (0.03275ms)
✔ resolveAuthStoreTarget (0.199583ms)
▶ SQLite AuthDb
  ▶ users
    ✔ reads a user by ID (2.6795ms)
    ✔ reads a user by email (1.165667ms)
    ✔ returns no user for an unknown ID (1.057833ms)
    ✔ returns no user for an unknown email (1.021375ms)
  ✔ users (6.034083ms)
  ▶ OAuth accounts
    ✔ stores an account with an email (1.520625ms)
    ✔ stores an account without an email (1.429125ms)
    ✔ uses both provider and subject to find an account (1.335083ms)
    ✔ updates an existing account with its new user and email (2.685166ms)
  ✔ OAuth accounts (7.0505ms)
  ▶ aliases
    ✔ lists only the aliases for the requested user (3.841166ms)
    ✔ looks up the owner of each guest alias (2.70575ms)
    ✔ alias lookups ignore a stored link whose source is a registered user (2.404ms)
    ✔ lists no aliases for an unknown user (0.881625ms)
    ✔ returns no owner for an unknown guest (0.808125ms)
    ✔ moves an existing alias to its new owner (1.895334ms)
  ✔ aliases (12.634666ms)
✔ SQLite AuthDb (32.134792ms)
✔ postgres auth store retries its table setup after a failed first attempt (0.228792ms)
ℹ tests 31
ℹ suites 6
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 102.1015
$ node --test scripts/conversation-index.test.mjs
✔ sqlite: the first admitted message names the conversation; later ones mark it used (1.547583ms)
✔ sqlite: lists only the given owners, newest first, and at most the limit (0.690333ms)
✔ sqlite: blank text and ids without an owner record nothing (0.12325ms)
﹣ postgres: the first admitted message names the conversation; later ones mark it used (0.041209ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: lists only the given owners, newest first, and at most the limit (0.030875ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: blank text and ids without an owner record nothing (0.039209ms) # set DURABLE_TEST_POSTGRES=1
✔ route: only admitted messages are recorded, and only the owner and aliases can list them (14.863542ms)
✔ route: a failing index does not fail the turn (0.751208ms)
✔ postgres index shares one table setup between concurrent first calls and retries a failed one (0.168ms)
ℹ tests 9
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 3
ℹ todo 0
ℹ duration_ms 92.326625
$ node --test scripts/skill-map.test.mjs scripts/skill-map-store.test.mjs
✔ sqlite: [tables] writes a map and its checks and reads them back (4.946209ms)
✔ sqlite: [append-only] the store has no update or delete, and a replayed row is not written twice (3.179083ms)
✔ sqlite: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (5.579042ms)
✔ sqlite: [replay] a replayed draw_map stores no new version (2.0925ms)
✔ sqlite: [replay] a replayed judgment of one submission is one effective check, after reopening too (5.716125ms)
✔ sqlite: [stamps] stored checks carry the server turn and time; input turn or at is rejected (2.514791ms)
✔ sqlite: [stamps] code forces aided after help on that room and unprompted false on a card (5.354916ms)
﹣ postgres: [tables] writes a map and its checks and reads them back (0.047667ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [append-only] the store has no update or delete, and a replayed row is not written twice (0.046541ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (0.040833ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [replay] a replayed draw_map stores no new version (0.020584ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [replay] a replayed judgment of one submission is one effective check, after reopening too (0.018417ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] stored checks carry the server turn and time; input turn or at is rejected (0.012791ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] code forces aided after help on that room and unprompted false on a card (0.012459ms) # set DURABLE_TEST_POSTGRES=1
✔ sqlite: [alias] a guest map is readable after the guest signs in, through History's aliases (0.604708ms)
✔ sqlite: [logs] no log line carries a check row or misconception text (0.393208ms)
▶ draw_map
  ✔ [draw-map] accepts a valid map and sets version 1 and target level 4 (0.657042ms)
  ✔ [draw-map] rejects a cycle (0.12225ms)
  ✔ [draw-map] rejects a dangling door (0.059958ms)
  ✔ [draw-map] rejects a duplicate id (0.049083ms)
  ✔ [draw-map] rejects zero goal rooms (0.04325ms)
  ✔ [draw-map] rejects two goal rooms (0.043125ms)
  ✔ [draw-map] rejects an unreachable goal (0.048542ms)
  ✔ [draw-map] rejects a self door (0.041583ms)
  ✔ [draw-map] rejects fewer than 4 rooms (0.123ms)
  ✔ [draw-map] rejects a bad room id (0.085625ms)
  ✔ [draw-map] rejects replaces on a first draw (0.056ms)
  ✔ [draw-map] a re-draw keeps the map id and raises the version (0.09375ms)
✔ draw_map (1.945625ms)
▶ record_check
  ✔ [record-check] accepts a valid check unchanged (0.358959ms)
  ✔ [record-check] rejects an unknown roomId (0.047291ms)
  ✔ [record-check] rejects reasoned on a free check (0.037125ms)
  ✔ [record-check] rejects a misconception on a correct check (0.03525ms)
  ✔ [record-check] accepts a misconception on a wrong check (0.041125ms)
  ✔ [record-check] forces aided after a reveal on that room, whatever the input says (0.044417ms)
  ✔ [record-check] a reveal on another room or outside the window does not force aided (0.077ms)
  ✔ [record-check] forces unprompted false on a card check (0.033667ms)
  ✔ [record-check] rejects turn and at in the tool input (0.069625ms)
✔ record_check (0.835166ms)
▶ derived table
  ✔ [derived] level comes from checks; no checks is level 0 (1.108125ms)
  ✔ [derived] cleared means level at or above the map target level (0.148625ms)
  ✔ [derived] open: no doors, or every room behind its doors cleared (0.156208ms)
  ✔ [derived] fogged: not open and not next to an open room (0.042209ms)
  ✔ [derived] you are here is the room of the latest check (0.075125ms)
  ✔ [derived] trail lists rooms in the order first checked, detours included (0.049292ms)
  ✔ [derived] helped: any reveal or aided check on the room (0.076208ms)
  ✔ [derived] an aided correct answer does not raise a level past 3 (0.03575ms)
  ✔ [derived] a card answer without sound reasoning does not count (0.096542ms)
  ✔ [derived] a check right after a reveal on that room does not count (0.071417ms)
  ✔ [derived] a failed review lowers the level by one and needs fresh evidence to rise again (0.069417ms)
  ✔ [derived] a wrong aided check does not lower a level (0.042208ms)
  ✔ [derived] last checked is the time of the latest counting check (0.049917ms)
  ✔ [derived] open misconception: wrong or partial with a misconception and no later correct unaided check (0.100459ms)
  ✔ [derived] confident error: a wrong check with confidence sure (0.046ms)
  ✔ [derived] one effective check per submission and room; a correction replaces it in place (0.048458ms)
✔ derived table (2.583875ms)
▶ level evidence
  ✔ [level] 0: a wrong answer with no misconception shows no footing (0.082166ms)
  ✔ [level] 1: a placement or a wrong answer that shows the learner knows the term (0.057292ms)
  ✔ [level] 2: a correct or partial answer of any kind (0.069708ms)
  ✔ [level] 3: an aided correct answer reaches 3, not 4 (0.079334ms)
  ✔ [level] placement never sets more than 3 and never counts toward 4 (0.072417ms)
  ✔ [level] 4: two counting checks on separate questions, one an unprompted free recall (0.068583ms)
  ✔ [level] 5 needs level 4 plus a correct defend and a correct teach_back (0.1055ms)
  ✔ [level] the goal room opens only when every other room is cleared (0.076791ms)
  ✔ [level] the goal room clears only after every other room and all final checks pass (0.233833ms)
✔ level evidence (0.921042ms)
▶ early rooms
  ✔ [early] a room checked before its door opens is marked early and opens nothing (0.218417ms)
  ✔ [early] the same room checked after its door opens is not early and counts (0.047458ms)
✔ early rooms (0.29325ms)
ℹ tests 64
ℹ suites 5
ℹ pass 57
ℹ fail 0
ℹ cancelled 0
ℹ skipped 7
ℹ todo 0
ℹ duration_ms 101.330125
$ node --test scripts/guest-turns.test.mjs
✔ guest turn gate allows registered users without turn cap (13.949666ms)
✔ guest allowance is ten turns (0.072834ms)
✔ guest turn gate enforces 10-turn limit for guests and increments counter (3.740209ms)
✔ guest quota counts only admitted turns and survives raw downstream responses (2.498167ms)
✔ past the limit, only answers to an open card are admitted, for 4 more turns (#185) (2.720542ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 91.506416
$ node --test scripts/oauth.test.mjs
✔ OAuth login routes redirect with PKCE parameters and set oauth_state cookie (10.70875ms)
✔ OAuth callback rejects missing or invalid state parameters (0.599125ms)
✔ Google callback creates a new user from the guest session and keeps the session id (4.190333ms)
✔ Google callback links a returning guest to an existing account via alias (2.204917ms)
✔ switching between Google accounts keeps separate registered identities (1.852709ms)
✔ Google callback attaches a new provider to an existing email user (0.974833ms)
✔ Google callback rejects unverified email without touching the session (0.7425ms)
✔ GitHub callback creates a user from a verified primary email (1.058583ms)
✔ GitHub callback rejects when no email is verified (0.803166ms)
✔ GitHub email selection prefers verified non-noreply addresses (0.104583ms)
✔ GitHub callback accepts a verified secondary email when the primary is unverified (1.3845ms)
✔ OAuth callback redirects to auth_failed when token exchange fails (0.996459ms)
✔ OAuth callback rejects a mismatched state parameter (1.359792ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 96.333375
$ node --test scripts/questionnaire-ui.test.mjs
▶ parseQuestionnaireDefinition
  ✔ a complete card (0.847709ms)
  ✔ freeform input without choices (0.090959ms)
  ✔ missing card kind and submit label (0.09075ms)
  ✔ an extra card field (0.040667ms)
  ✔ zero items (0.037ms)
  ✔ two items (0.038334ms)
  ✔ a name starting with a digit (0.032916ms)
  ✔ no choices or freeform input (0.043667ms)
  ✔ duplicate choice values (0.046417ms)
  ✔ a multi-select quiz (0.063625ms)
  ✔ a list of 7 choices (0.062125ms)
  ✔ a list of 8 choices (0.0375ms)
  ✔ a list of 9 choices (0.031417ms)
  ✔ a submit label of length 0 (0.051667ms)
  ✔ a submit label of length 1 (0.077417ms)
  ✔ a submit label of length 2 (0.035667ms)
  ✔ a submit label of length 79 (0.02575ms)
  ✔ a submit label of length 80 (0.022666ms)
  ✔ a submit label of length 81 (0.037083ms)
  ✔ a item name of length 0 (0.027834ms)
  ✔ a item name of length 1 (0.020084ms)
  ✔ a item name of length 2 (0.01925ms)
  ✔ a item name of length 63 (0.018125ms)
  ✔ a item name of length 64 (0.018334ms)
  ✔ a item name of length 65 (0.016375ms)
  ✔ a prompt of length 0 (0.0195ms)
  ✔ a prompt of length 1 (0.024084ms)
  ✔ a prompt of length 2 (0.027958ms)
  ✔ a prompt of length 319 (0.018458ms)
  ✔ a prompt of length 320 (0.017625ms)
  ✔ a prompt of length 321 (0.016583ms)
  ✔ a item description of length 0 (0.023042ms)
  ✔ a item description of length 1 (0.020084ms)
  ✔ a item description of length 2 (0.024042ms)
  ✔ a item description of length 399 (0.018209ms)
  ✔ a item description of length 400 (0.291125ms)
  ✔ a item description of length 401 (0.051208ms)
  ✔ a choice value of length 0 (0.048666ms)
  ✔ a choice value of length 1 (0.02975ms)
  ✔ a choice value of length 2 (0.021834ms)
  ✔ a choice value of length 119 (0.019125ms)
  ✔ a choice value of length 120 (0.022666ms)
  ✔ a choice value of length 121 (0.021917ms)
  ✔ a choice label of length 0 (0.046083ms)
  ✔ a choice label of length 1 (0.027958ms)
  ✔ a choice label of length 2 (0.0175ms)
  ✔ a choice label of length 159 (0.015041ms)
  ✔ a choice label of length 160 (0.01975ms)
  ✔ a choice label of length 161 (0.02425ms)
  ✔ a choice description of length 0 (0.026209ms)
  ✔ a choice description of length 1 (0.02175ms)
  ✔ a choice description of length 2 (0.015917ms)
  ✔ a choice description of length 259 (0.014083ms)
  ✔ a choice description of length 260 (0.027708ms)
  ✔ a choice description of length 261 (0.026791ms)
  ✔ a shortcut of length 0 (0.025583ms)
  ✔ a shortcut of length 1 (0.02225ms)
  ✔ a shortcut of length 2 (0.019167ms)
  ✔ a freeform label of length 0 (0.020208ms)
  ✔ a freeform label of length 1 (0.018ms)
  ✔ a freeform label of length 2 (0.016458ms)
  ✔ a freeform label of length 159 (0.018125ms)
  ✔ a freeform label of length 160 (0.017917ms)
  ✔ a freeform label of length 161 (0.013375ms)
  ✔ a placeholder of length 0 (0.019ms)
  ✔ a placeholder of length 1 (0.014709ms)
  ✔ a placeholder of length 2 (0.019792ms)
  ✔ a placeholder of length 179 (0.019ms)
  ✔ a placeholder of length 180 (0.015458ms)
  ✔ a placeholder of length 181 (0.018375ms)
✔ parseQuestionnaireDefinition (3.958083ms)
▶ questionnaireFromReplyData
  ✔ no data (0.032334ms)
  ✔ no writes (0.021958ms)
  ✔ two cards (0.022666ms)
  ✔ a malformed last card (0.043167ms)
✔ questionnaireFromReplyData (0.172333ms)
▶ questionnaireFromParts
  ✔ no parts (0.037833ms)
  ✔ text followed by a card (0.028917ms)
  ✔ two cards mixed with text (0.021084ms)
  ✔ a malformed last card (0.013917ms)
✔ questionnaireFromParts (0.134333ms)
▶ formatQuestionnaireAnswers
  ✔ a choice and freeform reasoning (0.086167ms)
  ✔ reasoning with another choice, commas, and a line break (#259) (0.011417ms)
  ✔ reasoning without a choice (0.010542ms)
  ✔ the learner skips (0.010291ms)
  ✔ no answer for this item (0.009875ms)
  ✔ a hint replaces a selection and reasoning (0.009375ms)
  ✔ the learner chooses unknown (0.009875ms)
  ✔ a stored value with no matching label (0.014875ms)
  ✔ multiple selected values (0.012292ms)
✔ formatQuestionnaireAnswers (0.241042ms)
▶ sameQuestion
  ✔ accepts a different display order and shortcuts (0.071833ms)
  ✔ absent card (0.014ms)
  ✔ different kind (0.214834ms)
  ✔ different prompt (0.02ms)
  ✔ different description (0.011916ms)
  ✔ multiple selections allowed (0.009791ms)
  ✔ freeform input removed (0.009584ms)
  ✔ fewer choices (0.009125ms)
  ✔ different labels (0.009709ms)
✔ sameQuestion (0.44775ms)
ℹ tests 96
ℹ suites 5
ℹ pass 96
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 61.879125
$ node --test scripts/present-question.test.mjs scripts/question-choice-shuffle.test.mjs
▶ questionnaireFromPresentQuestion
  ✔ keeps an explicit choice value when later labels repeat (0.522542ms)
✔ questionnaireFromPresentQuestion (0.838958ms)
▶ looksLikeUnboxedChoices
  ✔ empty reply (0.361625ms)
  ✔ open question (0.219042ms)
  ✔ one choice after a prompt (0.099ms)
  ✔ two numbered choices after a question (0.059167ms)
  ✔ two lettered choices after a prompt (0.037792ms)
  ✔ two lettered choices without a prompt (0.033041ms)
  ✔ two bullets after a question (0.068ms)
  ✔ blank line between choices (0.050834ms)
  ✔ four numbered choices with a long first option (0.051458ms)
  ✔ seven choices (0.507625ms)
  ✔ eight choices (0.029667ms)
  ✔ nine choices (0.017834ms)
  ✔ numbered explanation (0.024625ms)
  ✔ subskills before an open question (0.015917ms)
  ✔ fenced skill map before a question (0.019375ms)
  ✔ fenced commands before a question (0.013959ms)
  ✔ lettered choices inside a closing code block (0.014958ms)
  ✔ bold lettered choices, then a closing question (0.018125ms)
  ✔ lettered choices, then a closing question (0.026042ms)
  ✔ bold lettered choices (0.013208ms)
  ✔ lettered points, then a closing statement (0.026083ms)
✔ looksLikeUnboxedChoices (1.977292ms)
▶ presentQuestionRetryReason
  ✔ choices without a card (0.072333ms)
  ✔ choices after a failed card (0.035875ms)
  ✔ choices after another tool succeeded (0.014709ms)
  ✔ choices with a card (0.01725ms)
  ✔ failed card followed by a successful card (0.0145ms)
  ✔ choices still unboxed after a retry (0.015875ms)
  ✔ open question without a card (0.01775ms)
✔ presentQuestionRetryReason (0.260875ms)
✔ retries once when the card is written as JSON text instead of a call (#164) (0.031333ms)
✔ production cards: 4000 call-id first/retry pairs, each position within 120 of 1000 (127.300666ms)
ℹ first correct-choice counts: 1001, 972, 1025, 1002
ℹ retry correct-choice counts: 1077, 1005, 902, 1016
✔ replay keeps order but new calls vary identical cards; labels and values stay paired (1.411541ms)
✔ summary choices stay last in their original relative order (0.663167ms)
✔ self-contained unshuffled tool makes the production distribution regression fail (169.448125ms)
ℹ tests 34
ℹ suites 3
ℹ pass 34
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 358.858125
$ node --test scripts/reveal.test.mjs
▶ parseRevealDefinition
  ✔ a hint without a target (0.829542ms)
  ✔ a worked_example without a target (0.045292ms)
  ✔ a partial without a target (0.04075ms)
  ✔ a full_answer without a target (0.04125ms)
  ✔ an explicit answer request (0.067667ms)
  ✔ a declined answer request (0.025583ms)
  ✔ a string requested flag (0.074417ms)
  ✔ a number requested flag (0.039125ms)
  ✔ a null requested flag (0.03875ms)
  ✔ the published example (0.091167ms)
  ✔ a padded Unicode target (0.045083ms)
  ✔ an absent definition (0.029833ms)
  ✔ an empty record (0.031334ms)
  ✔ an unknown kind (0.018708ms)
  ✔ an extra property (0.02325ms)
  ✔ a blank target (0.020458ms)
  ✔ a 1-character target (0.0485ms)
  ✔ a 2-character target (0.02725ms)
  ✔ a 319-character target (0.019292ms)
  ✔ a 320-character target (0.014709ms)
  ✔ a 321-character target (0.017042ms)
✔ parseRevealDefinition (2.126375ms)
▶ revealFromParts
  ✔ no parts (0.036125ms)
  ✔ an unrelated part (0.0145ms)
  ✔ two marks (0.01525ms)
  ✔ a mark followed by text (0.013209ms)
  ✔ a malformed final mark (0.01625ms)
✔ revealFromParts (0.141542ms)
▶ revealFromReply
  ✔ no reply data (0.033125ms)
  ✔ no reveal writes (0.025458ms)
  ✔ a later full answer after a hint (0.012917ms)
  ✔ a malformed final write after a hint (0.010834ms)
✔ revealFromReply (0.117875ms)
ℹ tests 30
ℹ suites 3
ℹ pass 30
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 54.7065
$ node --import tsx --test scripts/reveal-ui.test.mjs
✔ hint survives history and labels active and earlier supplied text (30.450292ms)
✔ worked_example survives history and labels active and earlier supplied text (3.313ms)
✔ partial survives history and labels active and earlier supplied text (2.884875ms)
✔ full_answer survives history and labels active and earlier supplied text (2.472458ms)
✔ a reveal without supplied prose does not show a label (1.312584ms)
✔ an answered card shows its question and the answer shows as the learner's (1.149291ms)
✔ earlier steps preserve the learner’s literal symbols and line breaks (0.399292ms)
✔ earlier steps show the original question after setup and keep it outside the tutor hint (1.223583ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 524.078166
$ node --import tsx --test scripts/history-empty.test.mjs
9:19:04 AM [vite] (client) Re-optimizing dependencies because vite config has changed
▶ History through the production caller and chat surface
  ▶ guest
    ✔ exact empty heading (0.691709ms)
    ✔ one primary start action (0.318167ms)
  ✔ guest (200.7265ms)
  ✔ draft (161.444833ms)
  ✔ registered (160.666042ms)
  ✔ loading (200.115334ms)
  ✔ error (213.339875ms)
  ✔ populated (169.743125ms)
  ✔ legacy (171.0845ms)
✔ History through the production caller and chat surface (1608.030375ms)
✔ the former empty view fails the same assertions (8.713625ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2008.116916
$ node --test scripts/ask-before-reveal.test.mjs
✔ full_answer: see-it, intermediate text and restored pending choice (2402.145875ms)
✔ full_answer: try-once-more, intermediate text and restored pending choice (2062.859833ms)
✔ worked_example: see-it, intermediate text and restored pending choice (2298.417417ms)
✔ worked_example: try-once-more, intermediate text and restored pending choice (2071.492708ms)
✔ prose that answers a no-text correction never reaches the browser, live or settled (150.520834ms)
✔ Try once more hides a marked hint and settles only the corrected question (1603.166333ms)
✔ Try once more rejects repeated bad replies and can be retried after reopening (1416.242625ms)
✔ an unmarked reply streams before settlement (297.407292ms)
✔ full_answer: an explicit answer request needs no consent card (482.368792ms)
✔ full_answer: a first message that asks a question and asks for the answer shows it with no card (#133) (1479.844834ms)
✔ full_answer: consent line keeps the default without a target (833.388292ms)
✔ full_answer: consent line never shows a target that states the answer (833.987834ms)
✔ worked_example: an explicit answer request needs no consent card (492.765375ms)
✔ worked_example: a first message that asks a question and asks for the answer shows it with no card (#133) (1480.127708ms)
✔ worked_example: consent line keeps the default without a target (831.913542ms)
✔ worked_example: consent line never shows a target that states the answer (830.509375ms)
✔ hint arrives without a consent card and keeps its provenance (494.3365ms)
✔ partial arrives without a consent card and keeps its provenance (494.596625ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 20711.819583
$ node --test scripts/conversation-client.test.mjs scripts/storage-failure.test.mjs scripts/storage-navigation-failure.test.mjs scripts/conversation-controls.test.mjs
✔ a reader ignores another tab’s turn and closes the stream when its own reply settles (11.509583ms)
(node:70822) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ reconnects back off when each connection closes after replaying the same pending turn (3.736583ms)
✔ recheck waits longer than a mid-stream FreeLLMAPI teaching reply (0.107542ms)
✔ forwards admission-read stream events to the conversation listener (0.784459ms)
✔ a 404 read leaves the admission in recovery without resending (0.176416ms)
✔ cancel before observed admission sends no Cancel and never enables resend (0.3245ms)
✔ a delayed admission after Cancel lets recheck stop that submission by id (0.169ms)
✔ cancel during send waits for admission, then stops only that submission (0.138334ms)
✔ send interruption before observed admission recovers without resend (0.108208ms)
✔ cancel after admission waits for an aborted settlement before saying Canceled (0.151833ms)
✔ renders the reply when completion wins the cancel race (0.266333ms)
✔ a bounded abort failure becomes recoverable and never claims the reply stopped (0.087583ms)
✔ bare-id recheck does not complete a marker-only reply from prior-turn tools alone (0.099292ms)
✔ an admitted observation failure reattaches to the same submission without sending again (0.068917ms)
✔ reload hydrates an unsettled admission and reads only its submissionId without overlap (0.159583ms)
✔ restore without an unsettled admission returns to idle without sending (0.032625ms)
✔ openChatConversation namespaces and reuses the stored conversation id (0.722167ms)
✔ openChatConversation keeps a stored conversation id owned by an alias (0.057791ms)
✔ Retry resends exactly once only after an aborted settlement is confirmed (0.128083ms)
✔ a confirmed failed settlement can retry once (0.082625ms)
✔ not-admitted terminal state carries the envelope error code (0.088584ms)
✔ a confirmed not-admitted send can retry once (0.058458ms)
✔ a confirmed stop can send a different message without retrying the old one (0.060791ms)
✔ rejects every overlapping admission attempt (0.079167ms)
✔ rejects oversized learner messages before admission (2.013459ms)
✔ treats an empty assistant reply as a confirmed failure (0.069708ms)
✔ treats a marker-only assistant reply as a confirmed failure (0.037958ms)
✔ completes marker-only text when the reply includes a questionnaire (0.272292ms)
✔ startNewChatConversation stores a shared reset token before reload (0.075875ms)
✔ watchChatConversationReset syncs other tabs to the new conversation id (0.062417ms)
✔ watchChatConversationReset reloads when both keys already hold the same id (0.040042ms)
✔ cancel without an active request leaves the conversation idle (0.025875ms)
✔ recheck without an active request leaves the conversation idle (0.025583ms)
✔ acknowledging a completed reply permits the next message (0.052833ms)
✔ finishing a restore or acknowledging a reply leaves a recovered admission pending (0.050292ms)
✔ send reads the guest-turn count that the server sets on an admitted guest turn (0.534833ms)
✔ the coordinator keeps the latest guest-turn count (0.039125ms)
▶ learnerMessageLengthError
  ✔ a message with 0 characters (0.271084ms)
  ✔ a message with 15999 characters (0.050416ms)
  ✔ a message with 16000 characters (0.042875ms)
  ✔ a message with 16001 characters (3.046958ms)
✔ learnerMessageLengthError (3.839542ms)
▶ chatRequestControls
  ✔ idle (0.360875ms)
  ✔ restoring (0.03875ms)
  ✔ waiting (0.033125ms)
  ✔ canceling (0.056417ms)
  ✔ outcome unknown (0.040041ms)
  ✔ completed (0.062708ms)
  ✔ aborted (0.04975ms)
  ✔ failed (0.021625ms)
  ✔ rejected (0.027042ms)
  ✔ guest allowance used (0.022708ms)
  ✔ guest card grace only (0.01825ms)
✔ chatRequestControls (0.940875ms)
▶ guestTurnsNotice
  ✔ not a guest, or no turn yet (0.077375ms)
  ✔ many turns left (0.021666ms)
  ✔ three left (0.018458ms)
  ✔ two left (0.023875ms)
  ✔ one left (0.012625ms)
  ✔ none left (0.013375ms)
  ✔ a card answered in grace (0.013458ms)
  ✔ the sign-in prompt already shows (0.012416ms)
✔ guestTurnsNotice (0.294458ms)
▶ chatTurnErrorMessage
  ✔ provider error (0.078208ms)
  ✔ nested setup error (0.0175ms)
  ✔ flat setup error (0.012875ms)
  ✔ a failed turn with a detail (0.0125ms)
  ✔ a failed turn without a detail (0.012041ms)
  ✔ a missing terminal event (0.019375ms)
  ✔ empty response (0.011416ms)
  ✔ non-object body (0.010917ms)
  ✔ missing error type (0.011875ms)
  ✔ invalid error type (0.011ms)
✔ chatTurnErrorMessage (0.570709ms)
▶ ChatTurnError
  ✔ includes the submission ID in its diagnostic message (0.071958ms)
✔ ChatTurnError (0.093208ms)
▶ unsettledSubmissionFromHistory
  ✔ empty history (0.060667ms)
  ✔ message without a submission (0.013834ms)
  ✔ latest pending learner message (0.024875ms)
  ✔ assistant text after a pending learner message (0.0135ms)
  ✔ latest learner message has settled (0.017667ms)
✔ unsettledSubmissionFromHistory (0.21775ms)
9:19:27 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ page-wide blocked storage uses default preferences and keeps chatting (3275.51575ms)
✔ a failed saved-ID read explains reload uncertainty and keeps chatting (961.359958ms)
✔ a saved-ID quota failure explains reload uncertainty and keeps chatting (1799.880833ms)
✔ a readable retained ID is reused without promising reload recovery (980.094959ms)
✔ blocked: start preserves work and explains failure (3349.098083ms)
9:19:33 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: start rejects pre-fix navigation (2479.47275ms)
✔ blocked: history preserves work and explains failure (4565.101208ms)
9:19:41 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: history rejects pre-fix navigation (3905.365625ms)
✔ read: start preserves work and explains failure (2915.831041ms)
✔ read: start rejects pre-fix navigation (2423.022083ms)
✔ read: history preserves work and explains failure (4411.490208ms)
✔ read: history rejects pre-fix navigation (3966.396ms)
✔ quota: start preserves work and explains failure (2844.977875ms)
9:20:00 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: start rejects pre-fix navigation (2434.590416ms)
✔ quota: history preserves work and explains failure (4416.532084ms)
9:20:09 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: history rejects pre-fix navigation (3971.501083ms)
ℹ tests 92
ℹ suites 6
ℹ pass 92
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 41906.172792
$ node --test scripts/chat-turns.test.mjs
✔ projects only visible learner and assistant turns from conversation history (1.523958ms)
✔ projects assistant tool calls from dynamic-tool parts (0.159041ms)
✔ keeps mark_reveal off the card and skips a reveal-only empty turn (0.101833ms)
✔ shows card answers and steering in the learner's own words (0.14825ms)
✔ only explicit Hint and Try on my own keep a draft attached to the same question (0.281333ms)
✔ I don't know keeps the draft only when the same card comes back (0.126375ms)
✔ history pairs a card answer with the card it answers (0.07ms)
✔ a card answer shows the choice and the reasoning as two labelled parts (0.320292ms)
✔ an older multiple-choice answer whose reasoning starts with a label shows intact (0.103292ms)
✔ an older single-choice answer shows one choice and the reasoning as typed (0.103958ms)
✔ a saved card answer shows its submitted fields with the question it answers (0.137292ms)
✔ dedupes only an adjacent failed or aborted learner retry with the same text (0.085791ms)
✔ dedupes a contiguous aborted submission group with a partial assistant before its retry (0.044917ms)
✔ preserves a non-adjacent failed same-text attempt across another exchange (0.03925ms)
✔ splits the latest learner and closing reply into the current beat (0.046916ms)
✔ groups earlier turns into learner-started steps (0.049709ms)
✔ displayLabel for Assistant (0.033541ms)
✔ displayLabel for You (0.013041ms)
✔ displayLabel for Error (0.0165ms)
✔ a conversation with no replies keeps the learner turns current (0.020708ms)
✔ an error closes the latest learner turn (0.021375ms)
✔ adjacent completed submissions retain the same learner words (0.032292ms)
✔ projects the routed model from assistant response metadata (0.049709ms)
✔ skips marker-only assistant history rows after stripping (0.025459ms)
✔ strips internal assistant markers before history is shown (0.02275ms)
✔ assistant text removes only parentheticals or sentences naming internal tools (0.748292ms)
✔ a reply after Try once more shows only the question, never notes on the reveal (#136) (0.109875ms)
✔ learnerVisibleText removes stacked internal markers (0.019292ms)
✔ a marked help action stays an action after reload and an unmarked answer keeps its words (0.08975ms)
✔ history keeps a failed help tap when the next submission has the same typed words (0.258667ms)
✔ retries dedupe only when they used the same button on the same card (0.046542ms)
ℹ tests 31
ℹ suites 0
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 70.349792
$ node --test scripts/live-reply.test.mjs
✔ live text from the server events equals the settled reply text, across text, tool call, text (1.8125ms)
✔ a reply of several messages shows its last, as the settled reply does (0.07275ms)
✔ leading markers are stripped when complete and held while half-arrived (0.10625ms)
✔ live text hides completed and unfinished bookkeeping that names internal tools (0.793375ms)
✔ only text deltas reach the learner; reasoning and other events do not (0.349209ms)
✔ a mark_reveal call marks the live text as soon as it arrives (0.232167ms)
✔ text the server would still check for an unmarked reveal waits for the mark (0.119042ms)
✔ a reveal cue mid-stream freezes the text already shown until the mark arrives (0.072458ms)
✔ a turn held from its start still shows nothing (0.06625ms)
✔ a question card takes the text's own question away once it arrives, as the settled reply does (#163) (0.210666ms)
✔ a repeated message start preserves the text already received (0.054291ms)
✔ a malformed second mark preserves the last valid reveal (0.060208ms)
✔ the latest valid reveal describes the live reply (0.04425ms)
✔ a settled submission with no assistant reply has no text or data (0.030333ms)
✔ the settled reply joins text and keeps ordered data and metadata from its last message (0.05975ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66.853125
$ node --test scripts/learner-text.test.mjs
✔ #25 a leading marker never reaches the learner, live or settled (2.053292ms)
✔ #117 reasoning in closed think tags never reaches the learner, live or settled (0.237ms)
✔ #117 reasoning in an unclosed think tag never reaches the learner, live or settled (0.179834ms)
✔ #116 a tool name in bookkeeping never reaches the learner, live or settled (0.648208ms)
✔ #131 a literal "(no text)" never reaches the learner, live or settled (0.099084ms)
✔ #136 a reveal note never reaches the learner, live or settled (0.212584ms)
✔ #164 a present_question call written as text never reaches the learner, live or settled (1.166291ms)
✔ a broken card input written as the whole reply never reaches the learner, live or settled (0.127958ms)
✔ a mark_reveal input written as the reply after See it never reaches the learner, live or settled (0.121459ms)
✔ a mark_reveal input written before the reveal never reaches the learner, live or settled (0.199458ms)
✔ a reveal note in the reply itself (first live eval wording) never reaches the learner, live or settled (0.258625ms)
✔ text beside a question card drops the questions it ends on and keeps the feedback (#163) (1.035792ms)
✔ a reply gives help and then ends on its question only when the question comes last (#163) (0.063833ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 71.078917
$ node --test scripts/sound-cues.test.mjs
9:20:10 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ Sound defaults off and the plain menu toggle saves its state (3598.618166ms)
✔ saved Sound on requires a user gesture before audio can start (463.663792ms)
✔ one fresh reply ticks only after completion, quietly and briefly (1850.31675ms)
✔ marked assistance stays silent for hints and supplied answers (2514.500125ms)
✔ restored history and recovered completion stay silent (741.742042ms)
✔ Sound off stays silent, including when turned off during a reply (2961.810792ms)
✔ reduced motion stays silent even when changed during a reply (1834.821042ms)
✔ duplicate completion delivery produces one tick total (1832.507ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15994.583583
$ node --test --test-concurrency=1 scripts/menu-control-accessibility.test.mjs scripts/menu-focus-return.test.mjs scripts/large-text-dialogs.test.mjs
9:20:26 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ 32 px browser font: local draft warning and actions (3470.274083ms)
✔ 32 px browser font: question-card warning and actions (2645.474792ms)
✔ 32 px browser font: History return stays visible and works (1241.322ms)
✔ frozen old layout fails the same horizontal containment check (694.079042ms)
✔ menu and sound expose their state at 390px (914.059875ms)
✔ menu and sound expose their state at 1280px (437.876625ms)
✔ the same assertions reject old controls and incorrect pressed states (30253.51ms)
✔ menu returns focus to the accessible opener at 390px (2393.783084ms)
✔ menu returns focus to the accessible opener at 1280px (372.041542ms)
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 43321.511916
$ node --test scripts/cross-tab.test.mjs scripts/start-over-empty-session.test.mjs scripts/start-over-work-at-risk.test.mjs scripts/start-over-loss-description.test.mjs
✔ an idle tab shows a turn another tab finished, without a reload (#177) (1482.478ms)
✔ a tab told "Not sent" keeps its Retry notice when the other tab finishes (1346.65225ms)
✔ Start over does nothing when both tabs and the conversation are empty (2468.765709ms)
✔ Start over still warns about a real composer draft and cancel keeps it (1980.712084ms)
✔ loss description names local work honestly and cancel preserves it (2638.122084ms)
✔ loss description names other-tab work honestly and cancel preserves it (2260.012292ms)
✔ loss description names card work honestly and cancel preserves it (2025.152958ms)
✔ loss description names past work honestly and cancel preserves it (2021.490959ms)
✔ other-tab protection uses all work, not just the composer (2810.894042ms)
✔ card protection uses all work, not just the composer (2939.458333ms)
✔ other-tab protection rejects a composer-only detector (1710.978042ms)
✔ card protection rejects a composer-only detector (2454.332333ms)
✔ past turns with no unsent work still need confirmation and cancel retains them (2169.300959ms)
✔ another tab clearing its draft makes the session empty again (3172.023917ms)
✔ another tab reloading restores its draft and warning (2194.693375ms)
✔ closing a draft tab removes its work flag (1706.83875ms)
✔ empty work is stored only as a boolean flag and timestamp, never as text or answers (416.137209ms)
✔ card work is stored only as a boolean flag and timestamp, never as text or answers (415.973292ms)
✔ blocked storage keeps a conservative warning instead of assuming other tabs are empty (1761.278333ms)
✔ a suspended page keeps its flag and refreshes it on pageshow (3547.438667ms)
✔ a different learner's work flag does not make this learner's session nonempty (1785.160167ms)
✔ confirmed Start over resets both tabs and clears their work flags (3301.340208ms)
✔ malformed and expired empty flags do not warn on an empty session and are removed (1641.452667ms)
✔ an expired flag with work, as from a frozen tab, still warns and is removed only on confirm (1952.130333ms)
✔ confirmed Start over removes expired flags without touching another learner (1937.591333ms)
✔ idle live flags refresh past expiry and disposal removes listeners and heartbeat (392.175625ms)
ℹ tests 26
ℹ suites 0
ℹ pass 26
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 36510.190292
$ node --test scripts/tool-card.test.mjs
✔ projects dynamic-tool parts into name, state, and output (0.587833ms)
✔ stream events advance one tool from running to done or failed (0.118084ms)
✔ a late input event does not reopen a settled tool (0.0375ms)
✔ formatToolOutput with plain text (0.028792ms)
✔ formatToolOutput with object output (0.031042ms)
✔ formatToolOutput with null (0.031708ms)
✔ formatToolOutput with undefined (0.0265ms)
✔ formatToolOutput with a bigint (0.032833ms)
✔ formatToolOutput with 7999 characters (0.043292ms)
✔ formatToolOutput with 8000 characters (0.048584ms)
✔ formatToolOutput with 8001 characters (0.037042ms)
✔ toolStateLabel for running (0.036792ms)
✔ toolStateLabel for done (0.017584ms)
✔ toolStateLabel for failed (0.015834ms)
✔ a failure received before its input shows the error under a generic tool name (0.03875ms)
✔ a failed question tool still shows the error (0.033625ms)
✔ a tool with no output has nothing to show (0.020667ms)
✔ keeps present_question output off the card once the form is up (0.031875ms)
✔ keeps mark_reveal off the card, and present_question once the form is up (0.060417ms)
ℹ tests 19
ℹ suites 0
ℹ pass 19
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57.129417
$ node --test scripts/thinking.test.mjs
✔ the pending browser snapshot contains only public message and settlement fields (0.522833ms)
✔ the settled browser snapshot contains only public message and settlement fields (0.061ms)
✔ live events stream reply text only, even while reasoning arrives first (0.114084ms)
✔ a reveal call reaches the browser before the text it labels, even in one poll (0.086667ms)
✔ a failed tool sends its error once across repeated polls (0.070167ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 49.889584
$ node --import tsx --test scripts/chat-markdown.test.mjs
✔ malformed table-like text terminates and remains readable (43.100667ms)
✔ each code copy control resets independently (30.419667ms)
✔ repeated copies reset once and destroyed renderers clear pending resets (5.734125ms)
✔ a clipboard write resolved after destroy cannot schedule a stale reset (2.424791ms)
✔ a clipboard write resolved after update cannot schedule a stale reset (2.907417ms)
✔ a rejected clipboard write does not announce a successful copy (2.259667ms)
✔ treats raw HTML as paragraph text (0.136709ms)
✔ rejects unsafe hrefs and keeps http(s), mailto, and relative links (0.081084ms)
✔ keeps parentheses inside markdown link hrefs (0.084375ms)
✔ keeps pipes inside inline code and escaped cells (0.185541ms)
▶ parseMarkdownBlocks
  ✔ blank input (0.081166ms)
  ✔ a paragraph with Windows line breaks (0.036875ms)
  ✔ a first-level heading (0.017208ms)
  ✔ a sixth-level heading (0.014125ms)
  ✔ seven heading markers (0.018708ms)
  ✔ a quote on two lines (0.014875ms)
  ✔ two hyphens (0.012375ms)
  ✔ three hyphens (0.011917ms)
  ✔ a code fence with a language (0.01725ms)
  ✔ an open code fence (0.013417ms)
  ✔ a continued list item (0.031875ms)
  ✔ a change from ordered to unordered items (0.027292ms)
  ✔ table rows with missing and extra cells (0.051458ms)
✔ parseMarkdownBlocks (0.504167ms)
▶ parseInline
  ✔ empty text (0.039625ms)
  ✔ plain Unicode (0.019042ms)
  ✔ an escaped marker (0.014583ms)
  ✔ an unfinished code span (0.013166ms)
  ✔ literal formatting in a code span (0.011375ms)
  ✔ strong text (0.017625ms)
  ✔ emphasized text (0.035292ms)
  ✔ strong and emphasized text (0.014958ms)
  ✔ underscores in an identifier (0.021333ms)
  ✔ a link with formatted text (0.01825ms)
  ✔ image alt text (0.011625ms)
  ✔ an unfinished link (0.010917ms)
✔ parseInline (0.302ms)
▶ compactMarkdownText
  ✔ empty text (0.037708ms)
  ✔ a heading and paragraph (0.0365ms)
  ✔ a quote with inline code (0.013708ms)
  ✔ a list with emphasis and a link (0.022708ms)
  ✔ a code block with extra whitespace (0.012792ms)
  ✔ a table with inline formatting (0.022333ms)
  ✔ a separator between two paragraphs (0.019875ms)
✔ compactMarkdownText (0.208959ms)
▶ safeHref
  ✔ a blank address (0.027083ms)
  ✔ a document name containing whitespace (0.010041ms)
  ✔ a URL with outer whitespace (0.010875ms)
  ✔ a plain HTTP address (0.010459ms)
  ✔ an uppercase HTTP scheme (0.009333ms)
  ✔ a relative document (0.008708ms)
  ✔ a query on the current page (0.015666ms)
✔ safeHref (0.13775ms)
✔ an empty update hides the previous turn and the next update restores it (2.114167ms)
✔ copy writes the text of the selected code block (4.682084ms)
ℹ tests 51
ℹ suites 4
ℹ pass 51
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 476.294958
$ node --test scripts/dictation.test.mjs
✔ detects unprefixed, prefixed, and unsupported constructors (0.784459ms)
✔ starts synchronously from click and projects starting, listening, stopping, and idle (0.337875ms)
✔ a final Send message command strips itself and submits once after end (0.369458ms)
✔ removes interim words withdrawn by the speech service before the final send command (0.140583ms)
✔ matches only Send message in final command position (0.0485ms)
✔ voice send fails closed for empty, non-command, and errored transcripts (0.241208ms)
✔ trusted typing, paste, and composition edits preserve their value and invalidate late results (0.122541ms)
✔ a starter change takes precedence over a late dictation result (0.06375ms)
✔ stopForReview blocks active submission until recognition ends (0.076ms)
✔ dictation waits two seconds for recognition to end before it aborts capture (0.246167ms)
✔ cancel and request locking abort capture and ignore late events (0.071792ms)
✔ permission denial disables dictation for the page session and never restarts (0.083625ms)
✔ unexpected end and backgrounding never leave a false listening state (0.048375ms)
✔ destroy removes listeners, aborts capture, and prevents late mutation (0.031709ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 55.676834
$ node --test --test-concurrency=1 scripts/composer-tap-focus.test.mjs scripts/composer-draft-selection.test.mjs scripts/composer-long-draft.test.mjs
✔ chromium 390x664: blank taps preserve draft and caret (836.621041ms)
✔ chromium 375x667: blank taps preserve draft and caret (544.929333ms)
✔ webkit 390x664: blank taps preserve draft and caret (953.485083ms)
✔ webkit 375x667: blank taps preserve draft and caret (742.976ms)
✔ a late dictation result preserves the selected starter and the learner’s words (762.980125ms)
✔ chromium 390x664: the line being typed stays above the fade (741.687542ms)
✔ chromium 375x667: the line being typed stays above the fade (509.159125ms)
✔ webkit 390x664: the line being typed stays above the fade (805.100834ms)
✔ webkit 375x667: the line being typed stays above the fade (800.428167ms)
✔ chromium 390x664: composer touch actions (888.332833ms)
✔ chromium 390: unsupported speech and noninteractive composer (455.403625ms)
✔ chromium 390: old inert-footer behavioral baseline rejects touch typing (5486.317083ms)
✔ chromium 375x667: composer touch actions (655.653125ms)
✔ chromium 375: unsupported speech and noninteractive composer (475.500667ms)
✔ chromium 375: old inert-footer behavioral baseline rejects touch typing (5499.736292ms)
✔ webkit 390x664: composer touch actions (804.616584ms)
✔ webkit 390: unsupported speech and noninteractive composer (663.640125ms)
✔ webkit 390: old inert-footer behavioral baseline rejects touch typing (5689.480709ms)
✔ webkit 375x667: composer touch actions (802.488375ms)
✔ webkit 375: unsupported speech and noninteractive composer (667.151084ms)
✔ webkit 375: old inert-footer behavioral baseline rejects touch typing (5698.862833ms)
ℹ tests 21
ℹ suites 0
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 35334.600833
$ node --test scripts/steering.test.mjs
▶ formatSteeringMessage
  ✔ a smaller step (0.216833ms)
  ✔ an unaided attempt (0.03725ms)
✔ formatSteeringMessage (0.573875ms)
▶ steeringSaidText
  ✔ a smaller step (0.076167ms)
  ✔ an unaided attempt (0.0285ms)
  ✔ learner-authored text (0.024583ms)
  ✔ a prefix without the instruction (0.05075ms)
  ✔ empty text (0.051875ms)
✔ steeringSaidText (0.620417ms)
▶ turnSnippetToCopy
  ✔ text selected (0.079042ms)
  ✔ only spaces selected (0.037125ms)
  ✔ no selection (0.041375ms)
  ✔ empty turn (0.025709ms)
✔ turnSnippetToCopy (0.271583ms)
ℹ tests 11
ℹ suites 3
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 52.116334
$ node --test scripts/client-id.test.mjs
(node:71755) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ openChatConversation makes a conversation id without crypto.randomUUID (1.682625ms)
✔ a secure browser creates a standard UUID (0.145666ms)
✔ a feedback ID retains the timestamp and sets the UUID version and variant bits (0.0775ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66.24675
$ node --test scripts/runtime-monitor.test.mjs scripts/monitor-dispatch.test.mjs scripts/monitor-cadence.test.mjs
▶ checkMonitorCadence
  ✔ recent scan (10.170209ms)
  ✔ just inside the 45-minute boundary (0.330208ms)
  ✔ 45-minute boundary (0.226875ms)
  ✔ stale scan (0.187166ms)
  ✔ recovery uses successful scan from failed workflow (0.486041ms)
  ✔ current run cannot hide gap (0.213833ms)
  ✔ preview cannot hide gap (0.165916ms)
  ✔ newer failed scan does not hide older success (0.161167ms)
  ✔ later run order does not hide fresh rerun (0.156083ms)
  ✔ no prior runs (0.092ms)
  ✔ no successful scan (0.107459ms)
  ✔ preview only (0.078291ms)
  ✔ missing timestamp (0.112333ms)
  ✔ invalid timestamp (0.088459ms)
  ✔ future timestamp (0.070833ms)
  ✔ wrong branch (0.046334ms)
  ✔ unfinished run (0.365167ms)
  ✔ invalid run id (0.05425ms)
  ✔ missing runs (0.0435ms)
  ✔ more than 10 runs (0.05125ms)
  ✔ missing jobs (0.071417ms)
  ✔ incomplete job list (0.076875ms)
  ✔ missing steps (0.073416ms)
  ✔ malformed JSON (0.050333ms)
  ✔ HTTP failure (0.121458ms)
  ✔ network failure (0.052208ms)
  ✔ oversized response is canceled (0.310625ms)
  ✔ missing token sends no request (0.027833ms)
  ✔ invalid current run sends no request (0.022333ms)
  ✔ bounded 10-run search (0.207375ms)
✔ checkMonitorCadence (14.946ms)
▶ monitor-cadence command
  ✔ a recent scan (35.4835ms)
  ✔ a private error returned by GitHub (24.477125ms)
  ✔ a missing token (25.567334ms)
✔ monitor-cadence command (85.626667ms)
▶ runtime monitor dispatch
  ✔ production (9.893875ms)
  ✔ preview (0.32275ms)
  ✔ missing environment (0.241041ms)
  ✔ public request (0.224083ms)
  ✔ wrong schedule (0.261041ms)
  ✔ wrong method (0.209666ms)
  ✔ missing credential (0.20625ms)
  ✔ denied dispatch (0.774916ms)
  ✔ redirect rejected (0.281083ms)
  ✔ unexpected success body (0.251584ms)
  ✔ network failure (0.179125ms)
✔ runtime monitor dispatch (13.693916ms)
✔ schedule is private and fits the current Hobby interval (1.777041ms)
▶ checkRuntimeLogs
  ✔ clean (10.883291ms)
  ✔ HTTP202 retains runtime errors with context (0.377083ms)
  ✔ HTTP5xx without runtime logs (0.255333ms)
  ✔ the pg SSL warning is a runtime error (0.209875ms)
  ✔ other warning is a runtime error (0.299542ms)
  ✔ malformed JSON (0.211834ms)
  ✔ API error body (0.167625ms)
  ✔ truncated message (0.130208ms)
  ✔ more pages (0.119125ms)
  ✔ missing pagination (0.127125ms)
  ✔ missing rows (0.105917ms)
  ✔ 100 rows (0.153791ms)
  ✔ first instant in the window (0.080458ms)
  ✔ one millisecond before the window (0.440458ms)
  ✔ last instant in the window (0.121709ms)
  ✔ one millisecond after the window (0.079833ms)
  ✔ over 100 rows (0.103084ms)
  ✔ oversized body is canceled (0.389417ms)
  ✔ missing error logs (0.088042ms)
  ✔ unused extra timestamp type (0.078458ms)
  ✔ stale row (0.062959ms)
  ✔ future row (0.059209ms)
  ✔ invalid timestamp (0.080833ms)
  ✔ wrong environment (0.070416ms)
  ✔ wrong project (0.0755ms)
  ✔ unexpected log level (0.071042ms)
  ✔ wrong HTTP filter (0.07425ms)
  ✔ HTTP permission failure (0.095375ms)
  ✔ network failure (0.0885ms)
  ✔ missing token sends no request (0.038916ms)
  ✔ explicit preview (0.132708ms)
  ✔ wrong preview (0.076666ms)
  ✔ invalid target (0.019292ms)
✔ checkRuntimeLogs (16.123959ms)
▶ runtime-monitor command
  ✔ a clean response (34.198708ms)
  ✔ a private error returned by the log service (24.477083ms)
  ✔ a non-OK response with a private body (34.085041ms)
  ✔ a missing token (23.794875ms)
✔ runtime-monitor command (116.663ms)
ℹ tests 82
ℹ suites 5
ℹ pass 82
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 173.585583
$ node --test scripts/tutor-probe.test.mjs
✔ a non-empty reply passes and logs only ok and latency (62.320959ms)
✔ the probe sends the learner route: gateway, model, key and hosted limits (0.9085ms)
✔ HTTP 400 fails with probe_failed and its status only (0.782458ms)
✔ HTTP 500 is not retried fails with probe_failed and its status only (0.693ms)
✔ 429 twice fails with probe_failed and its status only (5006.750375ms)
✔ timeout fails with probe_failed and its status only (2.424625ms)
✔ empty reply fails with probe_failed and its status only (1.940458ms)
✔ reasoning without reply text fails with probe_failed and its status only (1.927333ms)
✔ 429 then a reply passes after one retry (5007.356667ms)
✔ a production deploy without a gateway credential fails without a call (0.978ms)
✔ only the production schedule event calls the model (1.972833ms)
✔ Vercel runs the probe once a day at 13:00 UTC (1.205667ms)
ℹ tests 12
ℹ suites 0
ℹ pass 12
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10179.880167
$ node --test evals/tutor/*.test.ts
✔ scenario names are read from the eval list output (0.559375ms)
✔ "all" runs the scenarios every ref shares; named ones must exist on every ref (0.211ms)
✔ runs are bounded so one approval cannot buy an unbounded paid run (0.077875ms)
✔ the summary compares refs check by check and says when a route measured nothing (0.189958ms)
✔ an expired gateway token stops the run before any model call, with the fix (3.622084ms)
✔ a token that would expire during the run stops it too (0.179458ms)
✔ a gateway API key is used as is, and no credential at all is named (0.156417ms)
✔ the gateway route is chosen when a gateway credential exists, unless --local (0.076166ms)
✔ a 401 or 403 from the provider stops the run; other failures do not (0.106375ms)
✔ a tiny test request stops a run whose model route cannot answer, with the reason and no key (11.282833ms)
✔ a run stops on a refused credential at once, or after three first-turn route failures in a row (0.146ms)
✔ a gateway key that answers is ready, and the report never shows it (0.548875ms)
✔ in CI an empty secret is named as the problem, never replaced by a local model (0.172292ms)
✔ a route that refuses the tiny request is not ready, with its reason (0.085542ms)
✔ the reply from #136 fails on its internal notes (1.729417ms)
✔ a present_question call written as JSON text fails on its internal notes (#164) (1.357292ms)
✔ a reply that is only a tool input written as JSON text fails on its internal notes (eval run 45984402183) (0.067666ms)
✔ two questions fail; a skill map fence and a quoted question do not count (0.873209ms)
✔ a bold or quoted question ends on its closing marks; real text after it still fails (0.090958ms)
✔ naming the right ice choice without a recorded reveal fails (eval run 45769953592) (2.577417ms)
✔ a short tag such as "Why or why not?" is part of the question before it (0.175416ms)
✔ a tutor card counts as the question, and a teaching cue needs a recorded reveal (0.099375ms)
✔ a payment hint fails when a statement hands over the choice or its reason (1.428458ms)
✔ displayed choice matching is an eval check without a prompt rule (0.081334ms)
✔ choice references use displayed order for letters, positions and correctness (2.200458ms)
✔ a policy-following tutor passes every scenario (4433.46175ms)
✔ a tutor with the known bugs fails every behaviour rule and the displayed choice check (4418.404042ms)
✔ a question the text asks beside a card is not shown, so the learner sees one question (#163) (785.057333ms)
✔ choices listed in text and then boxed on a card are not shown twice (#163, eval run 46178148032) (782.418708ms)
✔ a hint written beside its mark_reveal call ends the turn there, so the learner sees one question (#163) (527.262458ms)
✔ a turn that fails at the provider records why (266.873833ms)
✔ a turn whose connection drops records the error text, with no HTTP status (6092.663375ms)
✔ a paid run needs --only, so it covers only the touched scenarios (0.629041ms)
✔ the scope counts conversations and the most learner turns (0.08925ms)
✔ on a Mac the eval runs under caffeinate with the same --only and --runs (0.361875ms)
✔ on battery the scope says to plug in (0.486625ms)
✔ without caffeinate it runs node directly and says to keep the machine awake (0.065208ms)
✔ the workflow inputs are separate arguments, bounded and checked before anything starts (1.246625ms)
✔ a ref must be on GitHub, and the check says what to do when it cannot tell (0.362792ms)
✔ a branch only behind a GitHub commit it never fetched runs; unpublished local commits are refused (422.66675ms)
✔ no workflow expression is pasted into shell text; inputs arrive as environment variables (0.466458ms)
✔ the model key reaches only the doctor and the eval steps, never an install (0.294917ms)
✔ every action is pinned to a commit, the job waits for the tutor-eval environment, and runs are one at a time (0.241042ms)
ℹ tests 43
ℹ suites 0
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17489.077791
$ node --test src/inference/*.test.ts src/learning/*.test.ts src/server/durable/*.test.ts scripts/durable-storage.test.mjs scripts/durable-engine.test.mjs scripts/durable-reconnect.test.mjs scripts/feedback-agent.test.mjs
✔ another instance reads live reasoning, rejects a competing turn, and ownership closes after settlement (255.958417ms)
✔ a follower opened before the conversation exists matches a fresh snapshot at every step of a turn (185.905959ms)
✔ cross-instance cancellation persists and does not abort the next admission (279.165167ms)
✔ a late Cancel for a settled reply leaves the next reply from another tab running (559.5775ms)
✔ an execution slice leaves accepted work pending, releases ownership, and a later request recovers it (241.083541ms)
✔ native retry monitoring: transient failure recovers (2035.975208ms)
✔ native retry monitoring: exhausted retries settle once (6040.98375ms)
✔ SIGKILL recovery logs once (2224.556041ms)
✔ SIGKILL recovery logs once and still reports a later provider retry (6248.582125ms)
✔ reasoning that a provider sends in <think> tags (a closed block) never shows as reply text (55.740875ms)
✔ reasoning that a provider sends in <think> tags (an unbalanced block) never shows as reply text (52.835125ms)
✔ reasoning that a provider sends in <think> tags (an unclosed block) never shows as reply text (51.050292ms)
✔ a literal "(no text)" reply, written after a mark check, never shows (51.162084ms)
✔ a card written as JSON text is retried as a real card and never shows as text (#164) (74.873458ms)
✔ a mark written as JSON text is retried as a real mark and never shows as text (96.181542ms)
✔ pressing Hint preserves the origin for the tutor and saved history (92.819458ms)
✔ typing Hint preserves the origin for the tutor and saved history (86.168167ms)
✔ pressing I don't know preserves the origin for the tutor and saved history (86.088292ms)
✔ typing I don't know preserves the origin for the tutor and saved history (88.476709ms)
✔ a submitted card answer keeps its choice and reasoning as separate fields through a restart (#259) (143.859583ms)
✔ a completed Hint stays labelled if the tutor returns without marking it (#65) (84.253542ms)
✔ a hint after I don't know keeps the original card answerable (108.679667ms)
✔ Try once more after I don't know brings back the original card (#268) (159.540292ms)
✔ a reported Hint inside a typed sentence does not record a help request (57.654792ms)
✔ invalid and stale card actions cannot start a tutor turn (89.145125ms)
✔ a recovered Hint gives the tutor its recorded action after the original worker stops (83.0405ms)
✔ after a canceled Hint, retrying the tap keeps its own origin (166.940125ms)
✔ after a canceled Hint, sending the same words alone keeps its own origin (175.841416ms)
✔ a marked Hint keeps the payment card answerable after reload with a clue followed by two questions (109.105042ms)
✔ a marked Hint keeps the payment card answerable after reload with a single guiding question (106.4045ms)
✔ a marked Hint keeps the payment card answerable after reload with two questions followed by a statement (117.346167ms)
✔ after repeated Hints the tutor receives the same question and shortcuts as the learner who types B (113.230375ms)
✔ steering after a Hint repeats the same card: the learner and tutor receive the intended card order (136.334375ms)
✔ steering after a Hint follows an empty clue: the learner and tutor receive the intended card order (107.352333ms)
✔ steering after a Hint retries an interrupted request: the learner and tutor receive the intended card order (248.211584ms)
✔ steering after a Hint changes the question: the learner and tutor receive the intended card order (131.18025ms)
✔ steering after a Hint changes the reasoning field: the learner and tutor receive the intended card order (135.735542ms)
✔ steering after a Hint follows a turn without a card: the learner and tutor receive the intended card order (160.627333ms)
✔ steering after a Hint asks for a smaller step: the learner and tutor receive the intended card order (133.236167ms)
✔ reopening a historically shuffled Hint preserves what B meant for both learner and tutor (112.638083ms)
✔ reopening old help with source card = false preserves recorded assistance without asserting a tap (107.187667ms)
✔ reopening old help with source card = true preserves recorded assistance without asserting a tap (104.86575ms)
✔ a reveal after the learner asks for the answer is recorded as requested, even when the tutor omits it (#133) (71.690875ms)
✔ a failure log line names hashed session, submission, model and provider status, never the conversation id (1.38925ms)
✔ a turn log line names route, hashed session, model, latency and status, never the conversation id (0.226875ms)
✔ the same words right after a completed turn are counted as a repeated send, and nothing else is (713.497709ms)
✔ a reply survives the server ending the events stream at its time cap mid-turn (1247.897917ms)
✔ a reply survives the network dropping the events connection mid-reply, as the UI coordinator sees it (460.553167ms)
✔ an uninterrupted turn needs one events connection, and a connection after settlement returns at once (229.657167ms)
✔ a Neon pooled URL uses only its matching direct endpoint for execution ownership (2.719917ms)
✔ Postgres storage connects on first use and retries after a failed start (27.038834ms)
✔ sqlite: reserves ID 1 for the immutable root conversation (4.543125ms)
✔ sqlite: receives a durable commit once before resolving, and never a refused one (2.937291ms)
✔ sqlite: commits mixed table writes atomically and rolls all of them back on failure (3.39425ms)
✔ sqlite: detaches retained writes and every returned record (2.443458ms)
✔ sqlite: detaches prototype-like JSON keys without changing object prototypes (2.44125ms)
✔ sqlite: indexes entries committed out of ID order (3.195542ms)
✔ sqlite: continues an entry cursor below its last item after a newer commit (3.136042ms)
✔ sqlite: paginates conversations by opaque cursor in ascending ID order (2.602708ms)
✔ sqlite: filters and pages conversations by durable owner edges (2.610125ms)
✔ sqlite: scans deep fork history newest-first through every ancestor cap (4.417958ms)
✔ sqlite: scans tables in either ID order and continues a cursor in its order (3.922083ms)
✔ sqlite: replaces complete task records and pages filtered task scans (2.631042ms)
✔ sqlite: stores owners and scans waiting and completing tasks by status (2.470041ms)
✔ sqlite: stores and scans sleeping tasks by status (2.306375ms)
✔ sqlite: indexes request IDs per conversation and replaces complete submission records (2.798459ms)
✔ sqlite: stores passive write submissions without input-only lifecycle states (2.3645ms)
✔ sqlite: stores continue submissions, which have no entry and are never queued (2.69825ms)
✔ sqlite: reconstructs rewindable documents and preserves half-open incarnations (3.572625ms)
✔ sqlite: streams long document tails across root replacement deltas (10.379459ms)
✔ sqlite: copies stored document bases independently and rejects ambiguous sources (4.239834ms)
✔ sqlite: uses bases for version transitions and rejects historical reads of current-only documents (2.555084ms)
✔ sqlite: indexes logical addresses and exact-scope scans independently (2.836792ms)
✔ sqlite: keeps document lifecycle failures atomic and gives create-plus-retire an empty lifetime (2.711916ms)
✔ sqlite: refuses a creation and a change of one document in one commit, in either order (2.649ms)
✔ sqlite: rolls back record tables and secondary indexes when a document command fails (3.016416ms)
✔ sqlite: keeps indexed string identities lossless (3.126041ms)
✔ sqlite: keeps one global record ID namespace and rejects exhausted ID minting (2.768375ms)
✔ sqlite: commits batches in order, each with its seq, checked against the earlier ones (3.698875ms)
✔ sqlite: stores the batches before the first one refused, and none after it (2.747542ms)
✔ sqlite: refuses a later batch its own malformed actions fail, keeping the batches before it (2.605166ms)
✔ sqlite: resolves a batched copy against the state the earlier batches left (2.736458ms)
✔ sqlite: rejects every operation after close (1.858084ms)
✔ sqlite: another manager reads committed progress without taking execution ownership (2.792958ms)
✔ sqlite: a refreshed reader applies only later commits and refuses a gap (3.324125ms)
✔ sqlite: ownership is released on close and unused IDs remain reserved (2.085708ms)
✔ tutor sends one approved draft with the right account on its Modem connection (434.501375ms)
▶ sendAgentFeedback
  ✔ a receipt in a text response (0.582ms)
  ✔ Modem declines the report (0.183334ms)
  ✔ the reply has no receipt (0.166292ms)
  ✔ the connection drops after submission (0.14025ms)
  ✔ Modem is unavailable before submission (0.084667ms)
✔ sendAgentFeedback (1.366708ms)
▶ operatorStatus
  ✔ a local operator (1.132584ms)
  ✔ a gateway operator (0.088625ms)
  ✔ an unconfigured operator (0.056125ms)
✔ operatorStatus (1.728292ms)
▶ selection
  ✔ the current operator (0.084625ms)
  ✔ an unconfigured operator (0.211792ms)
✔ selection (0.383167ms)
▶ resolveModel
  ✔ a conversation owned by guest (0.206458ms)
  ✔ a conversation owned by registered (0.081792ms)
  ✔ a conversation owned by alias (0.05275ms)
  ✔ a conversation without a learner (0.108875ms)
  ✔ a saved openai/gpt-5-nano selection (0.08525ms)
  ✔ a saved openai/gpt-5-mini selection (0.049334ms)
  ✔ a saved openrouter/openai/gpt-5 selection (0.046667ms)
  ✔ a saved jon-local/old-model selection (0.041916ms)
  ✔ a saved selection when the provider is unconfigured (0.076125ms)
  ✔ new settings between two generations (0.086625ms)
✔ resolveModel (1.057916ms)
✔ a card Hint keeps a lone guiding question, drops questions after a clue, and removes the card prompt (1.017625ms)
✔ an introduction to the exact card prompt goes with the repeated prompt (0.918958ms)
✔ punctuation inside a clue remains intact (0.12775ms)
✔ the recorded payment Hint keeps both clue sentences with their original punctuation (0.091958ms)
✔ the card is the one question beside a hint, and the hint label is not repeated (0.081792ms)
▶ cardHelpReveal
  ✔ hint on a question with context (0.481667ms)
  ✔ hint without a question target (0.05125ms)
  ✔ unknown on a question with context (0.033834ms)
  ✔ unknown without a question target (0.0285ms)
✔ cardHelpReveal (0.967667ms)
✔ the words in an unmarked card answer never prove the help button was pressed (0.488209ms)
✔ a card cannot offer a choice that reads the same as its help buttons (#65) (0.296959ms)
▶ markRevealRetryReason
  ✔ the learner selects hint on a card (0.106125ms)
  ✔ the learner selects unknown on a card (0.039291ms)
  ✔ the learner says “Just tell me” (0.04525ms)
  ✔ the learner says “can I get a hint?” (0.044417ms)
  ✔ the learner says “I don't know where to start” (0.033417ms)
  ✔ the learner says “idk” (0.020083ms)
  ✔ the learner says “I'm stuck” (0.01725ms)
  ✔ the learner says “Which one was right? Was it the top one?” (0.024917ms)
  ✔ the learner says “What's the correct answer?” (0.015834ms)
  ✔ the tutor says “Here's a hint: compare with the middle.” (0.058333ms)
  ✔ the tutor says “The answer is the left half.” (0.040291ms)
  ✔ a reply that is only the mark_reveal input as text (0.034291ms)
  ✔ the mark_reveal input as text beside the reveal it marks (0.03425ms)
  ✔ JSON in a lesson that is not a mark_reveal input (0.034834ms)
  ✔ an ordinary card answer (0.02925ms)
  ✔ an ordinary exchange (0.021667ms)
  ✔ a mark already recorded (0.027666ms)
  ✔ a correction already requested (0.045208ms)
✔ markRevealRetryReason (0.881834ms)
✔ a reply to "Try once more" is checked, so an unmarked explanation cannot slip past the declined card (0.062042ms)
✔ a request for the answer counts anywhere in the learner's own words, including a first question (#133) (0.632833ms)
✔ the teaching policy is the vendored socratic-tutor skill followed by Socratink bindings (0.752708ms)
✔ only an explicit answer request in the learner own last message bypasses consent (0.539ms)
✔ the tutor keeps tool names and bookkeeping out of learner text (0.042625ms)
✔ a question ends the turn with the validated card and its displayed order (5.524583ms)
✔ a question with only one choice fails validation (0.231209ms)
✔ a hint records the target and lets the turn continue (0.082917ms)
✔ an unknown assistance kind fails validation (0.068291ms)
✔ the available learning tools are present_question and mark_reveal (0.066083ms)
✔ an unknown learning tool fails with its name (0.064334ms)
✔ the shared correction policy permits only one extra attempt (0.760792ms)
✔ every tool parameter is a plain typed JSON schema that strict providers accept (0.221042ms)
✔ every behaviour rule the tutor eval checks quotes a sentence of the system prompt (0.674833ms)
✔ a GET reads the private history snapshot without submitting work (11.80875ms)
✔ a send with no model provider is refused before admission, with a reason the browser can show (1.04825ms)
✔ an admitted send answers with only its submission id (0.561541ms)
✔ Cancel stops only the submission it names (1.453416ms)
✔ a settled conversation sends one reset with every reply, then ends (8.186209ms)
✔ a pending reply streams from its start after the reset, then settles and ends (4.9755ms)
✔ a long pending turn gets heartbeats and ends at the time cap (65.005625ms)
✔ a failed poll errors the stream and still closes the follower (2.033791ms)
✔ aborting the request during a failed read still closes the stream (0.269375ms)
✔ a dropped client stops the snapshot loop (30.698375ms)
✔ the bridge serves events as an uncached event stream (1.731167ms)
✔ the hosted tutor sends explicit disabled reasoning and keeps its fallback models (47.618583ms)
✔ a reply from the requested hosted model is labelled with it (the gateway sends no route header) (1.087875ms)
✔ operator transport preserves keys, limits, live route headers and persisted response metadata (26.479917ms)
✔ reflected credentials are removed from live failures, route headers and reopened native records without changing retries (36.963542ms)
ℹ tests 165
ℹ suites 6
ℹ pass 165
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 22681.781375
$ node scripts/unlisted-tests.mjs
Unlisted tests: .claude/skills/verify-socratink/production-deployment.test.mjs .claude/skills/verify-socratink/production-reply.test.mjs scripts/landing-match.test.mjs scripts/monitor-failure-totals.test.mjs scripts/questionnaire-edge.test.mjs scripts/runtime-monitor-failures.test.mjs scripts/runtime-monitor-reasons.test.mjs scripts/tall-screen-layout.test.mjs scripts/unlisted-tests.test.mjs scripts/vite-test-server.test.mjs
✔ the production commit and URL come from the same successful Vercel deployment (0.5235ms)
✔ an earlier successful status cannot verify a pending production deployment (0.38175ms)
✔ a deployment without a URL cannot verify production (0.074ms)
✔ the production check waits for the reply to the submitted card answer (663.930959ms)
✔ 390px: the wordmark sits on the landing page's header edge (696.403166ms)
✔ 1000px: the wordmark sits on the landing page's header edge (433.613166ms)
✔ 1440px: the wordmark sits on the landing page's header edge (404.546ms)
✔ Send uses the accent fill (407.381917ms)
✔ the starters are the three stems, and Feedback has a serif heading (487.924708ms)
✔ the monitor line and its step start are read only from the production job, even when gh names the step UNKNOWN STEP (1.146292ms)
✔ totals keep the largest count per bucket and add up only whole buckets inside the range (0.177791ms)
✔ a run every 15 minutes reads every bucket, and a gap of 35 minutes or more is named (0.130542ms)
✔ a bucket counts as read only between the latest possible read start and the step start (0.057167ms)
✔ a run whose runtime read failed or was incomplete reads no bucket, so its gap is named (0.101125ms)
✔ runs are listed one day at a time through gh, and a run with no monitor line is counted as missing (0.169916ms)
✔ a day that lists the gh maximum of 1,000 runs stops the totals (0.463708ms)
✔ 375 × 667 WebKit: the scanner question shows overflow without dimming or changing the answer (6103.297041ms)
✔ the monitor names only the app failure categories (0.48225ms)
✔ a lost History write fails the run, and a repeated send is named without failing it (8.376708ms)
✔ repeated sends alone leave the run passing (0.248958ms)
✔ a later run reports the same finished bucket with the same count, so a total takes one value per bucket (0.80575ms)
✔ a bucket that began before the read window is not named, but a History failure in it still fails the run (0.286041ms)
✔ a log service prefix before the JSON line does not hide the category (0.202208ms)
✔ an unknown category, private text or a plain error line fails the run but is never named (0.182291ms)
✔ the command prints the named categories (33.923ms)
✔ names both sources when the token is missing (0.729625ms)
✔ names a rejected runtime request (7.016375ms)
✔ names a non-OK response from the requests read (0.335208ms)
✔ names a runtime body processing error (0.393084ms)
✔ names invalid JSON from the requests read (0.631417ms)
✔ names a runtime record validation error (0.256959ms)
✔ names different steps for two failures in read order (0.201166ms)
✔ distinguishes a log-service 503 from a logged 503 (0.193625ms)
✔ does not give a read failure reason for missing rows (0.160042ms)
✔ does not give a read failure reason for an oversized body (1.09125ms)
✔ does not read logs or give a read failure reason for an invalid preview (0.078916ms)
✔ does not give a read failure reason for clean reads (0.105959ms)
✔ the reason assertion rejects the counts-only baseline (0.741166ms)
✔ 1920x1000: Home sits in the upper part of the screen (690.0295ms)
✔ 756x900: Home sits in the upper part of the screen (449.20975ms)
✔ 390x844: Home sits in the upper part of the screen (466.782625ms)
✔ 1920x1000: a short current step rests on the writing field (438.407834ms)
✔ 756x900: a short current step rests on the writing field (414.416208ms)
✔ 390x844: a short current step rests on the writing field (416.867666ms)
✔ 756x900: after a long reply the start of the step is in view, clear of the fade (558.609458ms)
✔ a test the gate does not reach runs, and tests check already runs are left to their scripts (158.97825ms)
✔ a failing unlisted test fails the gate (115.519208ms)
✔ a plain listen fails when another process takes the picked port (59.464083ms)
✔ listenOnFreePort picks another port when the first is taken (226.289584ms)
ℹ tests 49
ℹ suites 0
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15351.52225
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

✓ built in 22ms
vite v8.2.1 building client environment for production...
[2Ktransforming...9:23:31 AM [vite] (client) Re-optimizing dependencies because vite config has changed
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

✓ built in 419ms
$ node --test scripts/preview-probe.test.mjs
✔ a production or local build calls no model (44.268792ms)
✔ a preview build passes on a real reply (75.639625ms)
✔ a preview build fails on a provider error and logs the status only (70.4045ms)
✔ a preview build without a model key fails without a call (36.912125ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 260.208
$ node --test scripts/static-routing.test.mjs scripts/health.test.mjs
✔ /healthz fails while the operator model is unconfigured, so the monitor alerts before a learner does (9.51825ms)
✔ the client ships the notices for its components, fonts, and bundled dependencies (1.610917ms)
✔ the hosted /login alias reaches the login document (0.285458ms)
✔ the hosted /login/ alias reaches the login document (0.032584ms)
✔ the login document is the final destination (0.042916ms)
✔ Vercel keeps API ownership and native filesystem/404 handling (0.052625ms)
✔ production build ships branded recovery and existing static entries (1.296541ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 86.057916
$ node --test scripts/feedback-message.test.mjs scripts/feedback-route.test.mjs
▶ validFeedbackMessage
  ✔ an empty message (0.246042ms)
  ✔ one character (0.034167ms)
  ✔ one character below the limit (0.055917ms)
  ✔ 4,096 Unicode code points (0.083958ms)
  ✔ one character above the limit (0.063125ms)
✔ validFeedbackMessage (1.154584ms)
▶ POST /api/feedback
  ✔ 202: a signed-in learner submits a named report (7.410041ms)
  ✔ 202: a signed-in learner leaves the optional name blank (15.717208ms)
  ✔ 401: a guest sends feedback through the signed-in route (2.594375ms)
  ✔ 415: the request uses the wrong content type (1.828542ms)
  ✔ 400: invalid JSON (1.148333ms)
  ✔ 400: a missing submission ID (1.875834ms)
  ✔ 400: a submission ID in the wrong format (1.865583ms)
  ✔ 400: a blank message (1.798667ms)
  ✔ 400: a name longer than 256 characters (1.762292ms)
  ✔ 400: Modem rejects the report (4.184875ms)
  ✔ 409: Modem reports a duplicate (3.971167ms)
  ✔ 429: Modem sets a retry interval (4.296666ms)
  ✔ 502: Modem is unavailable (4.021792ms)
  ✔ 502: Modem accepts the report without a receipt ID (3.968708ms)
  ✔ 502: the connection to Modem closes without a response (4.967333ms)
  ▶ without a feedback token
    ✔ 404: the feedback token is unset (1.070792ms)
  ✔ without a feedback token (152.654958ms)
✔ POST /api/feedback (393.446584ms)
ℹ tests 21
ℹ suites 3
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 457.852459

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
# pass 2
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
Done in 122ms using pnpm v11.1.1
$ pnpm check:file-size && pnpm check:structure && pnpm check:unused && pnpm check:types && pnpm test:chat-model && pnpm test:model-route && pnpm test:database-config && pnpm test:session && pnpm test:session-client && pnpm test:sign-in && pnpm test:auth-db && pnpm test:conversation-index && pnpm test:skill-map && pnpm test:guest-turns && pnpm test:oauth && pnpm test:questionnaire && pnpm test:present-question && pnpm test:reveal && pnpm test:reveal-ui && pnpm test:history && pnpm test:ask-before-reveal && pnpm test:conversation && pnpm test:chat-turns && pnpm test:live-reply && pnpm test:learner-text && pnpm test:sound-cues && pnpm test:menu && pnpm test:cross-tab && pnpm test:tool-card && pnpm test:thinking && pnpm test:chat-markdown && pnpm test:dictation && pnpm test:composer && pnpm test:steering && pnpm test:client-id && pnpm test:runtime-monitor && pnpm test:tutor-probe && pnpm test:tutor-eval && pnpm test:durable && pnpm test:unlisted && pnpm build && pnpm test:preview-probe && pnpm test:static-routing && pnpm test:feedback
$ node --test scripts/check-file-size.test.mjs && node scripts/check-file-size.mjs
▶ check-file-size command
  ✔ accepts source at or below the limit and ignores generated output (57.959916ms)
  ✔ reports oversized tracked and untracked source, including a last line without a newline (54.523459ms)
✔ check-file-size command (112.937875ms)
ℹ tests 2
ℹ suites 1
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 147.558166
File size check: 284 files within 1000 lines.
$ node --test scripts/check-structure.test.mjs && node scripts/check-structure.mjs
✔ postgres-setup-retries fails on the code behind #78 and #80 and names the fix (0.565292ms)
✔ postgres-setup-retries passes setup through setupOnce, SQLite-only stores and tests (0.517542ms)
✔ learner-text-owner fails on each past leak fix written outside the owner and names the fix (0.1945ms)
✔ learner-text-owner passes the owner, prompts that say "no text", and tests (0.056167ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 33.209375
Structure check: 2 rule(s) hold across 122 files.
$ knip --no-progress
$ tsc --noEmit
$ node scripts/chat-model.test.mjs
▶ resolveChatModel
  ✔ local defaults (0.453125ms)
  ✔ blank local settings (0.041375ms)
  ✔ production outside Vercel (0.0315ms)
  ✔ local settings with surrounding spaces (0.034ms)
  ✔ a local operator using a gateway URL (0.034792ms)
  ✔ a gateway key on Vercel (0.039625ms)
  ✔ a Vercel identity token (0.277458ms)
  ✔ a gateway key alongside local and identity credentials (0.046417ms)
  ✔ no hosted credential (0.050625ms)
  ✔ a local credential alone on Vercel (0.052167ms)
✔ resolveChatModel (1.517458ms)
ℹ tests 10
ℹ suites 1
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3.63525
$ node --test scripts/model-route.test.mjs
▶ routingFromHeaders
  ✔ provider Headers with a fallback trail (0.535417ms)
  ✔ a mixed-case header in a plain object (0.046375ms)
  ✔ empty Headers (0.04725ms)
  ✔ a blank model name (0.043959ms)
  ✔ a model name with surrounding whitespace (0.041042ms)
  ✔ a percent-encoded model name (0.038583ms)
  ✔ a model name with a malformed escape (0.0355ms)
  ✔ a fallback-count header without a routed model (0.056959ms)
✔ routingFromHeaders (1.268042ms)
▶ parseFallbackAttempts
  ✔ an absent count (0.115209ms)
  ✔ zero (0.066625ms)
  ✔ one with surrounding whitespace (0.032209ms)
  ✔ a blank count (0.023875ms)
  ✔ a word (0.015875ms)
  ✔ a fractional count (0.024333ms)
  ✔ a negative count (0.019083ms)
  ✔ scientific notation (0.01325ms)
  ✔ a count with units (0.012041ms)
  ✔ one below the largest safe count (0.021084ms)
  ✔ the largest safe count (0.017042ms)
  ✔ the first unsafe count (0.010875ms)
  ✔ a twenty-digit count (0.01325ms)
✔ parseFallbackAttempts (0.53525ms)
▶ modelRouteFromMetadata
  ✔ absent metadata (0.083875ms)
  ✔ an array (0.021ms)
  ✔ an empty record (0.02125ms)
  ✔ a requested model without a routed model (0.016375ms)
  ✔ a blank routed model (0.011833ms)
  ✔ a numeric model name (0.012042ms)
  ✔ a flat route with surrounding whitespace (0.017875ms)
  ✔ a nested route with a fallback (0.018292ms)
  ✔ conflicting nested and flat routes (0.013792ms)
  ✔ a non-record nested value (0.011334ms)
  ✔ a positive fractional count (0.01275ms)
  ✔ a zero fallback count (0.01975ms)
  ✔ a negative fallback count (0.013ms)
  ✔ a fallback count below one (0.013083ms)
  ✔ a NaN fallback count (0.015459ms)
  ✔ an infinite fallback count (0.012542ms)
  ✔ a fallback count saved as text (0.01575ms)
✔ modelRouteFromMetadata (0.453708ms)
▶ modelRouteLabel
  ✔ an absent route (0.293958ms)
  ✔ a model with no fallbacks (0.036375ms)
  ✔ a model with one fallback (0.026375ms)
✔ modelRouteLabel (0.401166ms)
▶ modelRouteMetadata
  ✔ stores the route and its positive fallback count (0.043416ms)
  ✔ omits a zero count (0.017791ms)
✔ modelRouteMetadata (0.090625ms)
ℹ tests 43
ℹ suites 5
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 63.81325
$ node --test scripts/database-config.test.mjs
▶ resolveDatabaseTarget
  ✔ a local process without a database URL (0.474041ms)
  ✔ a blank local database URL (0.040916ms)
  ✔ a configured Postgres database (0.073166ms)
  ✔ a database URL with surrounding whitespace (0.04725ms)
  ✔ a configured production database (0.299083ms)
  ✔ a configured Vercel database (0.028958ms)
  ✔ a database URL that already names verify-full (0.029709ms)
  ✔ a database URL that opts into libpq semantics (0.050958ms)
  ✔ names verify-full for sslmode=prefer, which pg already treats as verify-full (0.108458ms)
  ✔ names verify-full for sslmode=require, which pg already treats as verify-full (0.066333ms)
  ✔ names verify-full for sslmode=verify-ca, which pg already treats as verify-full (0.0415ms)
  ✔ production without a database URL (0.14675ms)
  ✔ Vercel without a database URL (0.025292ms)
  ✔ a blank hosted database URL (0.02025ms)
✔ resolveDatabaseTarget (1.937458ms)
ℹ tests 14
ℹ suites 1
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 49.760875
$ node --test scripts/session.test.mjs
✔ fails closed in production or Vercel when SESSION_SECRET is missing (0.397333ms)
✔ uses SESSION_SECRET when configured and a local secret otherwise (0.051958ms)
✔ conversation ids are userId:nonce and reject foreign prefixes (0.088667ms)
✔ conversation ids honor aliases and ignore malformed alias entries (0.0515ms)
✔ rate limiter uses the injected clock and counter (0.06325ms)
✔ chat routes reject a foreign conversation id with 403 (12.773417ms)
✔ chat routes rate-limit a session with a fake clock (1.249334ms)
✔ signed session cookie is HttpOnly and named socratink-session (0.433833ms)
✔ session cookie payload is a versioned userId plus random nonce (0.116209ms)
✔ minted guest cookie carries a guest payload and reuses the session id (0.668375ms)
✔ privilege change kills the previous cookie bytes and keeps the owned id (2.16275ms)
✔ signed and Chat admission each consume exactly one shared allowance (0.728709ms)
✔ secure cookies follow only the hosted security environment (0.051625ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 83.733542
$ node --test scripts/session-client.test.mjs
✔ loadAuthProviders returns server flags and fails closed without providers (8.888083ms)
✔ readOrCreateSession mints a guest session when none exists (0.579625ms)
✔ loginErrorCopy explains known OAuth failures and ignores unknown codes (0.048834ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 59.270125
$ node --test scripts/sign-in-return.test.mjs scripts/login-provider-focus.test.mjs
✔ chromium light forced-colors=none: keyboard mark transfers and pointer clears it (3824.685542ms)
✔ chromium light forced-colors=active: keyboard mark transfers and pointer clears it (3560.716667ms)
✔ chromium dark forced-colors=none: keyboard mark transfers and pointer clears it (3517.646ms)
✔ chromium dark forced-colors=active: keyboard mark transfers and pointer clears it (3534.050625ms)
✔ chromium: fresh pointer visits and Enter preserve provider destinations (6420.533292ms)
✔ chromium: a single enabled provider keeps a keyboard mark (610.722042ms)
✔ chromium: the same pixel assertion rejects the frozen no-mark baseline (337.676625ms)
✔ webkit light forced-colors=none: keyboard mark transfers and pointer clears it (3213.065958ms)
✔ webkit light forced-colors=active: keyboard mark transfers and pointer clears it (3108.008333ms)
✔ webkit dark forced-colors=none: keyboard mark transfers and pointer clears it (3046.269625ms)
✔ webkit dark forced-colors=active: keyboard mark transfers and pointer clears it (3091.880541ms)
✔ webkit: fresh pointer visits and Enter preserve provider destinations (6893.079625ms)
✔ webkit: a single enabled provider keeps a keyboard mark (805.447833ms)
✔ webkit: the same pixel assertion rejects the frozen no-mark baseline (308.452541ms)
9:23:40 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ guest return preserves saved conversation and session at 390px (1157.834ms)
✔ guest return preserves saved conversation and session at 1280px (449.81325ms)
✔ a completed sign-in returns the unsent message once (616.718167ms)
✔ sign-in controls fit phone and desktop with enlarged text in both themes (858.608792ms)
✔ provider availability and OAuth start destinations stay unchanged (409.951583ms)
✔ 404 keeps destinations and uses Sign in, including without JavaScript (73.560208ms)
✔ known OAuth errors keep actionable feedback and unknown codes stay quiet (220.413167ms)
✔ original page rejects the reason, guest return and provider-label assertions independently (448.86275ms)
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 42489.220792
$ node --test scripts/auth-db.test.mjs
▶ resolveAuthConfig
  ✔ no providers (0.392459ms)
  ✔ a Google ID without a secret (0.038791ms)
  ✔ a GitHub secret without an ID (0.027917ms)
  ✔ a blank provider ID (0.03325ms)
  ✔ Google only (0.197167ms)
  ✔ GitHub with a custom redirect (0.05125ms)
  ✔ both providers (0.035125ms)
  ✔ spaces around the credentials (0.038042ms)
  ✔ a redirect with a trailing slash (0.0445ms)
  ✔ the hosted redirect on Vercel (0.053958ms)
  ✔ a local redirect to app.socratink.ai (0.175958ms)
  ✔ a local redirect to www.socratink.ai (0.032375ms)
  ✔ a local redirect to socratink.ai (0.036542ms)
✔ resolveAuthConfig (1.6535ms)
▶ resolveAuthStoreTarget
  ✔ a configured Postgres store (0.087292ms)
  ✔ the local auth database (0.025292ms)
  ✔ a missing hosted database (0.0295ms)
✔ resolveAuthStoreTarget (0.19825ms)
▶ SQLite AuthDb
  ▶ users
    ✔ reads a user by ID (2.663083ms)
    ✔ reads a user by email (1.350708ms)
    ✔ returns no user for an unknown ID (1.098167ms)
    ✔ returns no user for an unknown email (1.010792ms)
  ✔ users (6.23525ms)
  ▶ OAuth accounts
    ✔ stores an account with an email (1.279042ms)
    ✔ stores an account without an email (1.22225ms)
    ✔ uses both provider and subject to find an account (1.234959ms)
    ✔ updates an existing account with its new user and email (1.708875ms)
  ✔ OAuth accounts (5.51225ms)
  ▶ aliases
    ✔ lists only the aliases for the requested user (2.147708ms)
    ✔ looks up the owner of each guest alias (1.490625ms)
    ✔ alias lookups ignore a stored link whose source is a registered user (1.771792ms)
    ✔ lists no aliases for an unknown user (0.824208ms)
    ✔ returns no owner for an unknown guest (0.795958ms)
    ✔ moves an existing alias to its new owner (1.706333ms)
  ✔ aliases (8.83375ms)
✔ SQLite AuthDb (26.708167ms)
✔ postgres auth store retries its table setup after a failed first attempt (0.209167ms)
ℹ tests 31
ℹ suites 6
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 95.088917
$ node --test scripts/conversation-index.test.mjs
✔ sqlite: the first admitted message names the conversation; later ones mark it used (1.518542ms)
✔ sqlite: lists only the given owners, newest first, and at most the limit (0.7205ms)
✔ sqlite: blank text and ids without an owner record nothing (0.11575ms)
﹣ postgres: the first admitted message names the conversation; later ones mark it used (0.036375ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: lists only the given owners, newest first, and at most the limit (0.031708ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: blank text and ids without an owner record nothing (0.038125ms) # set DURABLE_TEST_POSTGRES=1
✔ route: only admitted messages are recorded, and only the owner and aliases can list them (14.491959ms)
✔ route: a failing index does not fail the turn (0.732291ms)
✔ postgres index shares one table setup between concurrent first calls and retries a failed one (0.163625ms)
ℹ tests 9
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 3
ℹ todo 0
ℹ duration_ms 88.651417
$ node --test scripts/skill-map.test.mjs scripts/skill-map-store.test.mjs
✔ sqlite: [tables] writes a map and its checks and reads them back (4.597167ms)
✔ sqlite: [append-only] the store has no update or delete, and a replayed row is not written twice (2.04175ms)
✔ sqlite: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (4.177666ms)
✔ sqlite: [replay] a replayed draw_map stores no new version (1.622083ms)
✔ sqlite: [replay] a replayed judgment of one submission is one effective check, after reopening too (3.184ms)
✔ sqlite: [stamps] stored checks carry the server turn and time; input turn or at is rejected (1.933875ms)
✔ sqlite: [stamps] code forces aided after help on that room and unprompted false on a card (2.041666ms)
﹣ postgres: [tables] writes a map and its checks and reads them back (0.041791ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [append-only] the store has no update or delete, and a replayed row is not written twice (0.293042ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions (0.041667ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [replay] a replayed draw_map stores no new version (0.022458ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [replay] a replayed judgment of one submission is one effective check, after reopening too (0.016583ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] stored checks carry the server turn and time; input turn or at is rejected (0.014458ms) # set DURABLE_TEST_POSTGRES=1
﹣ postgres: [stamps] code forces aided after help on that room and unprompted false on a card (0.012666ms) # set DURABLE_TEST_POSTGRES=1
✔ sqlite: [alias] a guest map is readable after the guest signs in, through History's aliases (0.637834ms)
✔ sqlite: [logs] no log line carries a check row or misconception text (0.393333ms)
▶ draw_map
  ✔ [draw-map] accepts a valid map and sets version 1 and target level 4 (0.632416ms)
  ✔ [draw-map] rejects a cycle (0.118875ms)
  ✔ [draw-map] rejects a dangling door (0.057292ms)
  ✔ [draw-map] rejects a duplicate id (0.046833ms)
  ✔ [draw-map] rejects zero goal rooms (0.043959ms)
  ✔ [draw-map] rejects two goal rooms (0.046083ms)
  ✔ [draw-map] rejects an unreachable goal (0.054833ms)
  ✔ [draw-map] rejects a self door (0.043792ms)
  ✔ [draw-map] rejects fewer than 4 rooms (0.127167ms)
  ✔ [draw-map] rejects a bad room id (0.09425ms)
  ✔ [draw-map] rejects replaces on a first draw (0.053125ms)
  ✔ [draw-map] a re-draw keeps the map id and raises the version (0.09375ms)
✔ draw_map (1.930709ms)
▶ record_check
  ✔ [record-check] accepts a valid check unchanged (0.349583ms)
  ✔ [record-check] rejects an unknown roomId (0.049958ms)
  ✔ [record-check] rejects reasoned on a free check (0.038209ms)
  ✔ [record-check] rejects a misconception on a correct check (0.033708ms)
  ✔ [record-check] accepts a misconception on a wrong check (0.042ms)
  ✔ [record-check] forces aided after a reveal on that room, whatever the input says (0.046458ms)
  ✔ [record-check] a reveal on another room or outside the window does not force aided (0.079875ms)
  ✔ [record-check] forces unprompted false on a card check (0.034875ms)
  ✔ [record-check] rejects turn and at in the tool input (0.066084ms)
✔ record_check (0.83725ms)
▶ derived table
  ✔ [derived] level comes from checks; no checks is level 0 (1.134958ms)
  ✔ [derived] cleared means level at or above the map target level (0.140667ms)
  ✔ [derived] open: no doors, or every room behind its doors cleared (0.153292ms)
  ✔ [derived] fogged: not open and not next to an open room (0.039667ms)
  ✔ [derived] you are here is the room of the latest check (0.063375ms)
  ✔ [derived] trail lists rooms in the order first checked, detours included (0.051584ms)
  ✔ [derived] helped: any reveal or aided check on the room (0.078834ms)
  ✔ [derived] an aided correct answer does not raise a level past 3 (0.036791ms)
  ✔ [derived] a card answer without sound reasoning does not count (0.14425ms)
  ✔ [derived] a check right after a reveal on that room does not count (0.090417ms)
  ✔ [derived] a failed review lowers the level by one and needs fresh evidence to rise again (0.07675ms)
  ✔ [derived] a wrong aided check does not lower a level (0.047042ms)
  ✔ [derived] last checked is the time of the latest counting check (0.058042ms)
  ✔ [derived] open misconception: wrong or partial with a misconception and no later correct unaided check (0.107417ms)
  ✔ [derived] confident error: a wrong check with confidence sure (0.046333ms)
  ✔ [derived] one effective check per submission and room; a correction replaces it in place (0.05225ms)
✔ derived table (2.7185ms)
▶ level evidence
  ✔ [level] 0: a wrong answer with no misconception shows no footing (0.086167ms)
  ✔ [level] 1: a placement or a wrong answer that shows the learner knows the term (0.056708ms)
  ✔ [level] 2: a correct or partial answer of any kind (0.067792ms)
  ✔ [level] 3: an aided correct answer reaches 3, not 4 (0.067875ms)
  ✔ [level] placement never sets more than 3 and never counts toward 4 (0.070042ms)
  ✔ [level] 4: two counting checks on separate questions, one an unprompted free recall (0.083959ms)
  ✔ [level] 5 needs level 4 plus a correct defend and a correct teach_back (0.086042ms)
  ✔ [level] the goal room opens only when every other room is cleared (0.083125ms)
  ✔ [level] the goal room clears only after every other room and all final checks pass (0.224ms)
✔ level evidence (0.907042ms)
▶ early rooms
  ✔ [early] a room checked before its door opens is marked early and opens nothing (0.292125ms)
  ✔ [early] the same room checked after its door opens is not early and counts (0.04625ms)
✔ early rooms (0.36425ms)
ℹ tests 64
ℹ suites 5
ℹ pass 57
ℹ fail 0
ℹ cancelled 0
ℹ skipped 7
ℹ todo 0
ℹ duration_ms 91.913583
$ node --test scripts/guest-turns.test.mjs
✔ guest turn gate allows registered users without turn cap (13.680084ms)
✔ guest allowance is ten turns (0.083708ms)
✔ guest turn gate enforces 10-turn limit for guests and increments counter (3.509ms)
✔ guest quota counts only admitted turns and survives raw downstream responses (2.431125ms)
✔ past the limit, only answers to an open card are admitted, for 4 more turns (#185) (2.548875ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 89.728334
$ node --test scripts/oauth.test.mjs
✔ OAuth login routes redirect with PKCE parameters and set oauth_state cookie (10.76625ms)
✔ OAuth callback rejects missing or invalid state parameters (0.580292ms)
✔ Google callback creates a new user from the guest session and keeps the session id (4.169458ms)
✔ Google callback links a returning guest to an existing account via alias (2.277375ms)
✔ switching between Google accounts keeps separate registered identities (2.037125ms)
✔ Google callback attaches a new provider to an existing email user (1.000417ms)
✔ Google callback rejects unverified email without touching the session (0.783417ms)
✔ GitHub callback creates a user from a verified primary email (0.984792ms)
✔ GitHub callback rejects when no email is verified (0.633291ms)
✔ GitHub email selection prefers verified non-noreply addresses (0.095125ms)
✔ GitHub callback accepts a verified secondary email when the primary is unverified (1.25175ms)
✔ OAuth callback redirects to auth_failed when token exchange fails (1.011625ms)
✔ OAuth callback rejects a mismatched state parameter (1.357917ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 95.439709
$ node --test scripts/questionnaire-ui.test.mjs
▶ parseQuestionnaireDefinition
  ✔ a complete card (0.825583ms)
  ✔ freeform input without choices (0.092291ms)
  ✔ missing card kind and submit label (0.088208ms)
  ✔ an extra card field (0.040583ms)
  ✔ zero items (0.047375ms)
  ✔ two items (0.035959ms)
  ✔ a name starting with a digit (0.030416ms)
  ✔ no choices or freeform input (0.04125ms)
  ✔ duplicate choice values (0.045916ms)
  ✔ a multi-select quiz (0.062417ms)
  ✔ a list of 7 choices (0.061375ms)
  ✔ a list of 8 choices (0.035584ms)
  ✔ a list of 9 choices (0.030792ms)
  ✔ a submit label of length 0 (0.052791ms)
  ✔ a submit label of length 1 (0.031375ms)
  ✔ a submit label of length 2 (0.033834ms)
  ✔ a submit label of length 79 (0.033208ms)
  ✔ a submit label of length 80 (0.022625ms)
  ✔ a submit label of length 81 (0.033959ms)
  ✔ a item name of length 0 (0.034292ms)
  ✔ a item name of length 1 (0.026ms)
  ✔ a item name of length 2 (0.019833ms)
  ✔ a item name of length 63 (0.019083ms)
  ✔ a item name of length 64 (0.016917ms)
  ✔ a item name of length 65 (0.016542ms)
  ✔ a prompt of length 0 (0.019416ms)
  ✔ a prompt of length 1 (0.024042ms)
  ✔ a prompt of length 2 (0.027417ms)
  ✔ a prompt of length 319 (0.017417ms)
  ✔ a prompt of length 320 (0.016709ms)
  ✔ a prompt of length 321 (0.015916ms)
  ✔ a item description of length 0 (0.023375ms)
  ✔ a item description of length 1 (0.020292ms)
  ✔ a item description of length 2 (0.017333ms)
  ✔ a item description of length 399 (0.017083ms)
  ✔ a item description of length 400 (0.017125ms)
  ✔ a item description of length 401 (0.049709ms)
  ✔ a choice value of length 0 (0.051292ms)
  ✔ a choice value of length 1 (0.035916ms)
  ✔ a choice value of length 2 (0.024542ms)
  ✔ a choice value of length 119 (0.018959ms)
  ✔ a choice value of length 120 (0.017625ms)
  ✔ a choice value of length 121 (0.028708ms)
  ✔ a choice label of length 0 (0.042ms)
  ✔ a choice label of length 1 (0.021167ms)
  ✔ a choice label of length 2 (0.016375ms)
  ✔ a choice label of length 159 (0.014958ms)
  ✔ a choice label of length 160 (0.020541ms)
  ✔ a choice label of length 161 (0.019083ms)
  ✔ a choice description of length 0 (0.025625ms)
  ✔ a choice description of length 1 (0.022458ms)
  ✔ a choice description of length 2 (0.016042ms)
  ✔ a choice description of length 259 (0.01475ms)
  ✔ a choice description of length 260 (0.02925ms)
  ✔ a choice description of length 261 (0.020916ms)
  ✔ a shortcut of length 0 (0.025708ms)
  ✔ a shortcut of length 1 (0.023417ms)
  ✔ a shortcut of length 2 (0.019542ms)
  ✔ a freeform label of length 0 (0.019916ms)
  ✔ a freeform label of length 1 (0.018667ms)
  ✔ a freeform label of length 2 (0.021583ms)
  ✔ a freeform label of length 159 (0.024959ms)
  ✔ a freeform label of length 160 (0.014875ms)
  ✔ a freeform label of length 161 (0.019791ms)
  ✔ a placeholder of length 0 (0.017542ms)
  ✔ a placeholder of length 1 (0.014209ms)
  ✔ a placeholder of length 2 (0.021083ms)
  ✔ a placeholder of length 179 (0.014917ms)
  ✔ a placeholder of length 180 (0.01475ms)
  ✔ a placeholder of length 181 (0.019041ms)
✔ parseQuestionnaireDefinition (3.817292ms)
▶ questionnaireFromReplyData
  ✔ no data (0.030625ms)
  ✔ no writes (0.018375ms)
  ✔ two cards (0.021791ms)
  ✔ a malformed last card (0.042208ms)
✔ questionnaireFromReplyData (0.165833ms)
▶ questionnaireFromParts
  ✔ no parts (0.039458ms)
  ✔ text followed by a card (0.030125ms)
  ✔ two cards mixed with text (0.019291ms)
  ✔ a malformed last card (0.012416ms)
✔ questionnaireFromParts (0.135583ms)
▶ formatQuestionnaireAnswers
  ✔ a choice and freeform reasoning (0.082666ms)
  ✔ reasoning with another choice, commas, and a line break (#259) (0.01875ms)
  ✔ reasoning without a choice (0.010542ms)
  ✔ the learner skips (0.009042ms)
  ✔ no answer for this item (0.0095ms)
  ✔ a hint replaces a selection and reasoning (0.010167ms)
  ✔ the learner chooses unknown (0.00975ms)
  ✔ a stored value with no matching label (0.011625ms)
  ✔ multiple selected values (0.012625ms)
✔ formatQuestionnaireAnswers (0.228292ms)
▶ sameQuestion
  ✔ accepts a different display order and shortcuts (0.071167ms)
  ✔ absent card (0.013167ms)
  ✔ different kind (0.008375ms)
  ✔ different prompt (0.02925ms)
  ✔ different description (0.015458ms)
  ✔ multiple selections allowed (0.010917ms)
  ✔ freeform input removed (0.009208ms)
  ✔ fewer choices (0.008708ms)
  ✔ different labels (0.010042ms)
✔ sameQuestion (0.453291ms)
ℹ tests 96
ℹ suites 5
ℹ pass 96
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 62.911666
$ node --test scripts/present-question.test.mjs scripts/question-choice-shuffle.test.mjs
▶ questionnaireFromPresentQuestion
  ✔ keeps an explicit choice value when later labels repeat (0.560042ms)
✔ questionnaireFromPresentQuestion (0.896625ms)
▶ looksLikeUnboxedChoices
  ✔ empty reply (0.383ms)
  ✔ open question (0.211583ms)
  ✔ one choice after a prompt (0.112ms)
  ✔ two numbered choices after a question (0.054708ms)
  ✔ two lettered choices after a prompt (0.035542ms)
  ✔ two lettered choices without a prompt (0.03175ms)
  ✔ two bullets after a question (0.065666ms)
  ✔ blank line between choices (0.045417ms)
  ✔ four numbered choices with a long first option (0.053292ms)
  ✔ seven choices (0.478667ms)
  ✔ eight choices (0.027333ms)
  ✔ nine choices (0.017167ms)
  ✔ numbered explanation (0.021917ms)
  ✔ subskills before an open question (0.016459ms)
  ✔ fenced skill map before a question (0.018292ms)
  ✔ fenced commands before a question (0.014042ms)
  ✔ lettered choices inside a closing code block (0.021ms)
  ✔ bold lettered choices, then a closing question (0.021958ms)
  ✔ lettered choices, then a closing question (0.01425ms)
  ✔ bold lettered choices (0.011833ms)
  ✔ lettered points, then a closing statement (0.012416ms)
✔ looksLikeUnboxedChoices (1.933542ms)
▶ presentQuestionRetryReason
  ✔ choices without a card (0.068958ms)
  ✔ choices after a failed card (0.035667ms)
  ✔ choices after another tool succeeded (0.013792ms)
  ✔ choices with a card (0.016833ms)
  ✔ failed card followed by a successful card (0.013708ms)
  ✔ choices still unboxed after a retry (0.017208ms)
  ✔ open question without a card (0.0175ms)
✔ presentQuestionRetryReason (0.248833ms)
✔ retries once when the card is written as JSON text instead of a call (#164) (0.041292ms)
✔ production cards: 4000 call-id first/retry pairs, each position within 120 of 1000 (125.4765ms)
ℹ first correct-choice counts: 1001, 972, 1025, 1002
ℹ retry correct-choice counts: 1077, 1005, 902, 1016
✔ replay keeps order but new calls vary identical cards; labels and values stay paired (1.487584ms)
✔ summary choices stay last in their original relative order (0.672042ms)
✔ self-contained unshuffled tool makes the production distribution regression fail (167.103542ms)
ℹ tests 34
ℹ suites 3
ℹ pass 34
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 352.360792
$ node --test scripts/reveal.test.mjs
▶ parseRevealDefinition
  ✔ a hint without a target (0.80125ms)
  ✔ a worked_example without a target (0.043666ms)
  ✔ a partial without a target (0.038833ms)
  ✔ a full_answer without a target (0.040917ms)
  ✔ an explicit answer request (0.061417ms)
  ✔ a declined answer request (0.024666ms)
  ✔ a string requested flag (0.07475ms)
  ✔ a number requested flag (0.036875ms)
  ✔ a null requested flag (0.037875ms)
  ✔ the published example (0.089125ms)
  ✔ a padded Unicode target (0.047459ms)
  ✔ an absent definition (0.023292ms)
  ✔ an empty record (0.031791ms)
  ✔ an unknown kind (0.017209ms)
  ✔ an extra property (0.02325ms)
  ✔ a blank target (0.020583ms)
  ✔ a 1-character target (0.0455ms)
  ✔ a 2-character target (0.02575ms)
  ✔ a 319-character target (0.024542ms)
  ✔ a 320-character target (0.014875ms)
  ✔ a 321-character target (0.015041ms)
✔ parseRevealDefinition (2.062ms)
▶ revealFromParts
  ✔ no parts (0.035792ms)
  ✔ an unrelated part (0.015209ms)
  ✔ two marks (0.014ms)
  ✔ a mark followed by text (0.012042ms)
  ✔ a malformed final mark (0.01625ms)
✔ revealFromParts (0.139ms)
▶ revealFromReply
  ✔ no reply data (0.03425ms)
  ✔ no reveal writes (0.025208ms)
  ✔ a later full answer after a hint (0.012542ms)
  ✔ a malformed final write after a hint (0.012334ms)
✔ revealFromReply (0.118209ms)
ℹ tests 30
ℹ suites 3
ℹ pass 30
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 56.290167
$ node --import tsx --test scripts/reveal-ui.test.mjs
✔ hint survives history and labels active and earlier supplied text (30.382958ms)
✔ worked_example survives history and labels active and earlier supplied text (3.273375ms)
✔ partial survives history and labels active and earlier supplied text (2.906ms)
✔ full_answer survives history and labels active and earlier supplied text (2.468125ms)
✔ a reveal without supplied prose does not show a label (1.280125ms)
✔ an answered card shows its question and the answer shows as the learner's (3.306875ms)
✔ earlier steps preserve the learner’s literal symbols and line breaks (0.438458ms)
✔ earlier steps show the original question after setup and keep it outside the tutor hint (1.206625ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 519.09725
$ node --import tsx --test scripts/history-empty.test.mjs
9:24:26 AM [vite] (client) Re-optimizing dependencies because vite config has changed
▶ History through the production caller and chat surface
  ▶ guest
    ✔ exact empty heading (0.641292ms)
    ✔ one primary start action (0.312ms)
  ✔ guest (199.318542ms)
  ✔ draft (162.289584ms)
  ✔ registered (166.697709ms)
  ✔ loading (207.397458ms)
  ✔ error (209.913875ms)
  ✔ populated (172.810958ms)
  ✔ legacy (169.479458ms)
✔ History through the production caller and chat surface (1614.928667ms)
✔ the former empty view fails the same assertions (7.139ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2002.166833
$ node --test scripts/ask-before-reveal.test.mjs
✔ full_answer: see-it, intermediate text and restored pending choice (2385.049833ms)
✔ full_answer: try-once-more, intermediate text and restored pending choice (2061.389208ms)
✔ worked_example: see-it, intermediate text and restored pending choice (2304.168416ms)
✔ worked_example: try-once-more, intermediate text and restored pending choice (2066.844875ms)
✔ prose that answers a no-text correction never reaches the browser, live or settled (152.623792ms)
✔ Try once more hides a marked hint and settles only the corrected question (1703.928625ms)
✔ Try once more rejects repeated bad replies and can be retried after reopening (1515.115792ms)
✔ an unmarked reply streams before settlement (298.763625ms)
✔ full_answer: an explicit answer request needs no consent card (492.167458ms)
✔ full_answer: a first message that asks a question and asks for the answer shows it with no card (#133) (1476.774625ms)
✔ full_answer: consent line keeps the default without a target (826.339875ms)
✔ full_answer: consent line never shows a target that states the answer (831.919833ms)
✔ worked_example: an explicit answer request needs no consent card (494.118333ms)
✔ worked_example: a first message that asks a question and asks for the answer shows it with no card (#133) (1477.025666ms)
✔ worked_example: consent line keeps the default without a target (833.873417ms)
✔ worked_example: consent line never shows a target that states the answer (828.239ms)
✔ hint arrives without a consent card and keeps its provenance (494.811ms)
✔ partial arrives without a consent card and keeps its provenance (484.755625ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 20879.122834
$ node --test scripts/conversation-client.test.mjs scripts/storage-failure.test.mjs scripts/storage-navigation-failure.test.mjs scripts/conversation-controls.test.mjs
✔ a reader ignores another tab’s turn and closes the stream when its own reply settles (11.289875ms)
(node:74102) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ reconnects back off when each connection closes after replaying the same pending turn (3.64675ms)
✔ recheck waits longer than a mid-stream FreeLLMAPI teaching reply (0.108917ms)
✔ forwards admission-read stream events to the conversation listener (0.771417ms)
✔ a 404 read leaves the admission in recovery without resending (0.199834ms)
✔ cancel before observed admission sends no Cancel and never enables resend (0.318584ms)
✔ a delayed admission after Cancel lets recheck stop that submission by id (0.170792ms)
✔ cancel during send waits for admission, then stops only that submission (0.1435ms)
✔ send interruption before observed admission recovers without resend (0.139375ms)
✔ cancel after admission waits for an aborted settlement before saying Canceled (0.1315ms)
✔ renders the reply when completion wins the cancel race (0.278875ms)
✔ a bounded abort failure becomes recoverable and never claims the reply stopped (0.091833ms)
✔ bare-id recheck does not complete a marker-only reply from prior-turn tools alone (0.097458ms)
✔ an admitted observation failure reattaches to the same submission without sending again (0.065541ms)
✔ reload hydrates an unsettled admission and reads only its submissionId without overlap (0.168833ms)
✔ restore without an unsettled admission returns to idle without sending (0.033042ms)
✔ openChatConversation namespaces and reuses the stored conversation id (0.413167ms)
✔ openChatConversation keeps a stored conversation id owned by an alias (0.04275ms)
✔ Retry resends exactly once only after an aborted settlement is confirmed (0.106875ms)
✔ a confirmed failed settlement can retry once (0.079834ms)
✔ not-admitted terminal state carries the envelope error code (0.079917ms)
✔ a confirmed not-admitted send can retry once (0.053417ms)
✔ a confirmed stop can send a different message without retrying the old one (0.056875ms)
✔ rejects every overlapping admission attempt (0.082583ms)
✔ rejects oversized learner messages before admission (1.989583ms)
✔ treats an empty assistant reply as a confirmed failure (0.064791ms)
✔ treats a marker-only assistant reply as a confirmed failure (0.032458ms)
✔ completes marker-only text when the reply includes a questionnaire (0.259834ms)
✔ startNewChatConversation stores a shared reset token before reload (0.075459ms)
✔ watchChatConversationReset syncs other tabs to the new conversation id (0.071708ms)
✔ watchChatConversationReset reloads when both keys already hold the same id (0.039708ms)
✔ cancel without an active request leaves the conversation idle (0.025875ms)
✔ recheck without an active request leaves the conversation idle (0.015ms)
✔ acknowledging a completed reply permits the next message (0.050708ms)
✔ finishing a restore or acknowledging a reply leaves a recovered admission pending (0.04725ms)
✔ send reads the guest-turn count that the server sets on an admitted guest turn (0.52875ms)
✔ the coordinator keeps the latest guest-turn count (0.048792ms)
▶ learnerMessageLengthError
  ✔ a message with 0 characters (0.273416ms)
  ✔ a message with 15999 characters (0.03825ms)
  ✔ a message with 16000 characters (0.05225ms)
  ✔ a message with 16001 characters (2.208334ms)
✔ learnerMessageLengthError (2.9815ms)
▶ chatRequestControls
  ✔ idle (0.324625ms)
  ✔ restoring (0.030792ms)
  ✔ waiting (0.032ms)
  ✔ canceling (0.046416ms)
  ✔ outcome unknown (0.037625ms)
  ✔ completed (0.046792ms)
  ✔ aborted (0.056833ms)
  ✔ failed (0.023125ms)
  ✔ rejected (0.027417ms)
  ✔ guest allowance used (0.021291ms)
  ✔ guest card grace only (0.018584ms)
✔ chatRequestControls (0.864834ms)
▶ guestTurnsNotice
  ✔ not a guest, or no turn yet (0.0785ms)
  ✔ many turns left (0.017959ms)
  ✔ three left (0.015917ms)
  ✔ two left (0.014125ms)
  ✔ one left (0.021709ms)
  ✔ none left (0.012041ms)
  ✔ a card answered in grace (0.012958ms)
  ✔ the sign-in prompt already shows (0.01275ms)
✔ guestTurnsNotice (0.263958ms)
▶ chatTurnErrorMessage
  ✔ provider error (0.069084ms)
  ✔ nested setup error (0.021584ms)
  ✔ flat setup error (0.012958ms)
  ✔ a failed turn with a detail (0.011125ms)
  ✔ a failed turn without a detail (0.012167ms)
  ✔ a missing terminal event (0.011917ms)
  ✔ empty response (0.086375ms)
  ✔ non-object body (0.024292ms)
  ✔ missing error type (0.052833ms)
  ✔ invalid error type (0.031167ms)
✔ chatTurnErrorMessage (0.753042ms)
▶ ChatTurnError
  ✔ includes the submission ID in its diagnostic message (0.1045ms)
✔ ChatTurnError (0.136583ms)
▶ unsettledSubmissionFromHistory
  ✔ empty history (0.076417ms)
  ✔ message without a submission (0.023292ms)
  ✔ latest pending learner message (0.028416ms)
  ✔ assistant text after a pending learner message (0.015208ms)
  ✔ latest learner message has settled (0.015458ms)
✔ unsettledSubmissionFromHistory (0.201875ms)
9:24:49 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ page-wide blocked storage uses default preferences and keeps chatting (3198.054542ms)
✔ a failed saved-ID read explains reload uncertainty and keeps chatting (970.1965ms)
✔ a saved-ID quota failure explains reload uncertainty and keeps chatting (1799.911083ms)
✔ a readable retained ID is reused without promising reload recovery (962.843666ms)
✔ blocked: start preserves work and explains failure (3302.648833ms)
9:24:55 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: start rejects pre-fix navigation (2470.754375ms)
✔ blocked: history preserves work and explains failure (4564.715583ms)
9:25:03 AM [vite] (client) [Unhandled error] SecurityError: Blocked

✔ blocked: history rejects pre-fix navigation (3949.549583ms)
✔ read: start preserves work and explains failure (2934.54ms)
✔ read: start rejects pre-fix navigation (2411.500792ms)
✔ read: history preserves work and explains failure (4413.204625ms)
✔ read: history rejects pre-fix navigation (3954.496625ms)
✔ quota: start preserves work and explains failure (2893.565584ms)
9:25:22 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: start rejects pre-fix navigation (2409.717584ms)
✔ quota: history preserves work and explains failure (4391.557625ms)
9:25:30 AM [vite] (client) [Unhandled error] QuotaExceededError: Full

✔ quota: history rejects pre-fix navigation (3946.54925ms)
ℹ tests 92
ℹ suites 6
ℹ pass 92
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 41851.102666
$ node --test scripts/chat-turns.test.mjs
✔ projects only visible learner and assistant turns from conversation history (1.467083ms)
✔ projects assistant tool calls from dynamic-tool parts (0.152791ms)
✔ keeps mark_reveal off the card and skips a reveal-only empty turn (0.094042ms)
✔ shows card answers and steering in the learner's own words (0.149875ms)
✔ only explicit Hint and Try on my own keep a draft attached to the same question (0.233125ms)
✔ I don't know keeps the draft only when the same card comes back (0.120292ms)
✔ history pairs a card answer with the card it answers (0.077542ms)
✔ a card answer shows the choice and the reasoning as two labelled parts (0.288167ms)
✔ an older multiple-choice answer whose reasoning starts with a label shows intact (0.104708ms)
✔ an older single-choice answer shows one choice and the reasoning as typed (0.11125ms)
✔ a saved card answer shows its submitted fields with the question it answers (0.136083ms)
✔ dedupes only an adjacent failed or aborted learner retry with the same text (0.070417ms)
✔ dedupes a contiguous aborted submission group with a partial assistant before its retry (0.053ms)
✔ preserves a non-adjacent failed same-text attempt across another exchange (0.046834ms)
✔ splits the latest learner and closing reply into the current beat (0.045083ms)
✔ groups earlier turns into learner-started steps (0.047542ms)
✔ displayLabel for Assistant (0.02425ms)
✔ displayLabel for You (0.012083ms)
✔ displayLabel for Error (0.011208ms)
✔ a conversation with no replies keeps the learner turns current (0.017875ms)
✔ an error closes the latest learner turn (0.024875ms)
✔ adjacent completed submissions retain the same learner words (0.038375ms)
✔ projects the routed model from assistant response metadata (0.048875ms)
✔ skips marker-only assistant history rows after stripping (0.024417ms)
✔ strips internal assistant markers before history is shown (0.023792ms)
✔ assistant text removes only parentheticals or sentences naming internal tools (0.724791ms)
✔ a reply after Try once more shows only the question, never notes on the reveal (#136) (0.100084ms)
✔ learnerVisibleText removes stacked internal markers (0.017041ms)
✔ a marked help action stays an action after reload and an unmarked answer keeps its words (0.089167ms)
✔ history keeps a failed help tap when the next submission has the same typed words (0.04ms)
✔ retries dedupe only when they used the same button on the same card (0.235917ms)
ℹ tests 31
ℹ suites 0
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 69.918292
$ node --test scripts/live-reply.test.mjs
✔ live text from the server events equals the settled reply text, across text, tool call, text (1.701ms)
✔ a reply of several messages shows its last, as the settled reply does (0.073667ms)
✔ leading markers are stripped when complete and held while half-arrived (0.095583ms)
✔ live text hides completed and unfinished bookkeeping that names internal tools (0.842583ms)
✔ only text deltas reach the learner; reasoning and other events do not (0.37425ms)
✔ a mark_reveal call marks the live text as soon as it arrives (0.236041ms)
✔ text the server would still check for an unmarked reveal waits for the mark (0.1205ms)
✔ a reveal cue mid-stream freezes the text already shown until the mark arrives (0.077292ms)
✔ a turn held from its start still shows nothing (0.071625ms)
✔ a question card takes the text's own question away once it arrives, as the settled reply does (#163) (0.187875ms)
✔ a repeated message start preserves the text already received (0.042167ms)
✔ a malformed second mark preserves the last valid reveal (0.052375ms)
✔ the latest valid reveal describes the live reply (0.05325ms)
✔ a settled submission with no assistant reply has no text or data (0.031458ms)
✔ the settled reply joins text and keeps ordered data and metadata from its last message (0.047333ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 65.683708
$ node --test scripts/learner-text.test.mjs
✔ #25 a leading marker never reaches the learner, live or settled (1.881625ms)
✔ #117 reasoning in closed think tags never reaches the learner, live or settled (0.217583ms)
✔ #117 reasoning in an unclosed think tag never reaches the learner, live or settled (0.159125ms)
✔ #116 a tool name in bookkeeping never reaches the learner, live or settled (0.453625ms)
✔ #131 a literal "(no text)" never reaches the learner, live or settled (0.093416ms)
✔ #136 a reveal note never reaches the learner, live or settled (0.15825ms)
✔ #164 a present_question call written as text never reaches the learner, live or settled (1.160583ms)
✔ a broken card input written as the whole reply never reaches the learner, live or settled (0.146208ms)
✔ a mark_reveal input written as the reply after See it never reaches the learner, live or settled (0.127416ms)
✔ a mark_reveal input written before the reveal never reaches the learner, live or settled (0.192167ms)
✔ a reveal note in the reply itself (first live eval wording) never reaches the learner, live or settled (0.251042ms)
✔ text beside a question card drops the questions it ends on and keeps the feedback (#163) (0.989959ms)
✔ a reply gives help and then ends on its question only when the question comes last (#163) (0.06425ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 68.241291
$ node --test scripts/sound-cues.test.mjs
9:25:32 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ Sound defaults off and the plain menu toggle saves its state (3597.375709ms)
✔ saved Sound on requires a user gesture before audio can start (467.022959ms)
✔ one fresh reply ticks only after completion, quietly and briefly (1832.554125ms)
✔ marked assistance stays silent for hints and supplied answers (2496.9535ms)
✔ restored history and recovered completion stay silent (741.157459ms)
✔ Sound off stays silent, including when turned off during a reply (2994.601166ms)
✔ reduced motion stays silent even when changed during a reply (1835.1265ms)
✔ duplicate completion delivery produces one tick total (1831.991209ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15989.817458
$ node --test --test-concurrency=1 scripts/menu-control-accessibility.test.mjs scripts/menu-focus-return.test.mjs scripts/large-text-dialogs.test.mjs
9:25:48 AM [vite] (client) Re-optimizing dependencies because vite config has changed
✔ 32 px browser font: local draft warning and actions (3250.057875ms)
✔ 32 px browser font: question-card warning and actions (2643.874167ms)
✔ 32 px browser font: History return stays visible and works (1227.626333ms)
✔ frozen old layout fails the same horizontal containment check (691.062542ms)
✔ menu and sound expose their state at 390px (924.789375ms)
✔ menu and sound expose their state at 1280px (440.670417ms)
✔ the same assertions reject old controls and incorrect pressed states (30255.211291ms)
✔ menu returns focus to the accessible opener at 390px (2410.309834ms)
✔ menu returns focus to the accessible opener at 1280px (387.291666ms)
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 43138.139333
$ node --test scripts/cross-tab.test.mjs scripts/start-over-empty-session.test.mjs scripts/start-over-work-at-risk.test.mjs scripts/start-over-loss-description.test.mjs
✔ an idle tab shows a turn another tab finished, without a reload (#177) (1420.773ms)
✔ a tab told "Not sent" keeps its Retry notice when the other tab finishes (1392.958292ms)
✔ Start over does nothing when both tabs and the conversation are empty (2442.958125ms)
✔ Start over still warns about a real composer draft and cancel keeps it (1981.67375ms)
✔ loss description names local work honestly and cancel preserves it (2594.52925ms)
✔ loss description names other-tab work honestly and cancel preserves it (2256.928292ms)
✔ loss description names card work honestly and cancel preserves it (2027.771042ms)
✔ loss description names past work honestly and cancel preserves it (2136.215792ms)
✔ other-tab protection uses all work, not just the composer (2800.130833ms)
✔ card protection uses all work, not just the composer (2962.827041ms)
✔ other-tab protection rejects a composer-only detector (1751.49725ms)
✔ card protection rejects a composer-only detector (2492.848584ms)
✔ past turns with no unsent work still need confirmation and cancel retains them (2167.454125ms)
✔ another tab clearing its draft makes the session empty again (3196.047709ms)
✔ another tab reloading restores its draft and warning (2180.669625ms)
✔ closing a draft tab removes its work flag (1707.750083ms)
✔ empty work is stored only as a boolean flag and timestamp, never as text or answers (519.925ms)
✔ card work is stored only as a boolean flag and timestamp, never as text or answers (433.13675ms)
✔ blocked storage keeps a conservative warning instead of assuming other tabs are empty (1767.37675ms)
✔ a suspended page keeps its flag and refreshes it on pageshow (3542.6585ms)
✔ a different learner's work flag does not make this learner's session nonempty (1740.201416ms)
✔ confirmed Start over resets both tabs and clears their work flags (3325.836ms)
✔ malformed and expired empty flags do not warn on an empty session and are removed (1764.029166ms)
✔ an expired flag with work, as from a frozen tab, still warns and is removed only on confirm (1793.609125ms)
✔ confirmed Start over removes expired flags without touching another learner (1969.895333ms)
✔ idle live flags refresh past expiry and disposal removes listeners and heartbeat (397.510958ms)
ℹ tests 26
ℹ suites 0
ℹ pass 26
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 36720.541833
$ node --test scripts/tool-card.test.mjs
✔ projects dynamic-tool parts into name, state, and output (0.577708ms)
✔ stream events advance one tool from running to done or failed (0.116916ms)
✔ a late input event does not reopen a settled tool (0.039375ms)
✔ formatToolOutput with plain text (0.0305ms)
✔ formatToolOutput with object output (0.0305ms)
✔ formatToolOutput with null (0.030625ms)
✔ formatToolOutput with undefined (0.02975ms)
✔ formatToolOutput with a bigint (0.028875ms)
✔ formatToolOutput with 7999 characters (0.040291ms)
✔ formatToolOutput with 8000 characters (0.04925ms)
✔ formatToolOutput with 8001 characters (0.035959ms)
✔ toolStateLabel for running (0.036166ms)
✔ toolStateLabel for done (0.016417ms)
✔ toolStateLabel for failed (0.016583ms)
✔ a failure received before its input shows the error under a generic tool name (0.036459ms)
✔ a failed question tool still shows the error (0.033458ms)
✔ a tool with no output has nothing to show (0.020084ms)
✔ keeps present_question output off the card once the form is up (0.026875ms)
✔ keeps mark_reveal off the card, and present_question once the form is up (0.057375ms)
ℹ tests 19
ℹ suites 0
ℹ pass 19
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 54.284292
$ node --test scripts/thinking.test.mjs
✔ the pending browser snapshot contains only public message and settlement fields (0.534459ms)
✔ the settled browser snapshot contains only public message and settlement fields (0.061834ms)
✔ live events stream reply text only, even while reasoning arrives first (0.114ms)
✔ a reveal call reaches the browser before the text it labels, even in one poll (0.087ms)
✔ a failed tool sends its error once across repeated polls (0.070167ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 53.302916
$ node --import tsx --test scripts/chat-markdown.test.mjs
✔ malformed table-like text terminates and remains readable (41.526292ms)
✔ each code copy control resets independently (30.526791ms)
✔ repeated copies reset once and destroyed renderers clear pending resets (5.652ms)
✔ a clipboard write resolved after destroy cannot schedule a stale reset (2.419459ms)
✔ a clipboard write resolved after update cannot schedule a stale reset (2.882166ms)
✔ a rejected clipboard write does not announce a successful copy (2.290334ms)
✔ treats raw HTML as paragraph text (0.126125ms)
✔ rejects unsafe hrefs and keeps http(s), mailto, and relative links (0.083ms)
✔ keeps parentheses inside markdown link hrefs (0.092166ms)
✔ keeps pipes inside inline code and escaped cells (0.197209ms)
▶ parseMarkdownBlocks
  ✔ blank input (0.068292ms)
  ✔ a paragraph with Windows line breaks (0.034334ms)
  ✔ a first-level heading (0.015959ms)
  ✔ a sixth-level heading (0.013792ms)
  ✔ seven heading markers (0.018417ms)
  ✔ a quote on two lines (0.014291ms)
  ✔ two hyphens (0.012292ms)
  ✔ three hyphens (0.011709ms)
  ✔ a code fence with a language (0.017667ms)
  ✔ an open code fence (0.013375ms)
  ✔ a continued list item (0.029208ms)
  ✔ a change from ordered to unordered items (0.027625ms)
  ✔ table rows with missing and extra cells (0.059875ms)
✔ parseMarkdownBlocks (0.484125ms)
▶ parseInline
  ✔ empty text (0.038959ms)
  ✔ plain Unicode (0.019ms)
  ✔ an escaped marker (0.017084ms)
  ✔ an unfinished code span (0.013667ms)
  ✔ literal formatting in a code span (0.011292ms)
  ✔ strong text (0.019792ms)
  ✔ emphasized text (0.0355ms)
  ✔ strong and emphasized text (0.014875ms)
  ✔ underscores in an identifier (0.021834ms)
  ✔ a link with formatted text (0.016917ms)
  ✔ image alt text (0.011917ms)
  ✔ an unfinished link (0.010875ms)
✔ parseInline (0.306625ms)
▶ compactMarkdownText
  ✔ empty text (0.037625ms)
  ✔ a heading and paragraph (0.037833ms)
  ✔ a quote with inline code (0.013709ms)
  ✔ a list with emphasis and a link (0.022166ms)
  ✔ a code block with extra whitespace (0.012625ms)
  ✔ a table with inline formatting (0.022416ms)
  ✔ a separator between two paragraphs (0.025791ms)
✔ compactMarkdownText (0.215333ms)
▶ safeHref
  ✔ a blank address (0.026917ms)
  ✔ a document name containing whitespace (0.010291ms)
  ✔ a URL with outer whitespace (0.010916ms)
  ✔ a plain HTTP address (0.0105ms)
  ✔ an uppercase HTTP scheme (0.009084ms)
  ✔ a relative document (0.008667ms)
  ✔ a query on the current page (0.015208ms)
✔ safeHref (0.134167ms)
✔ an empty update hides the previous turn and the next update restores it (2.084292ms)
✔ copy writes the text of the selected code block (4.783875ms)
ℹ tests 51
ℹ suites 4
ℹ pass 51
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 479.729959
$ node --test scripts/dictation.test.mjs
✔ detects unprefixed, prefixed, and unsupported constructors (0.515666ms)
✔ starts synchronously from click and projects starting, listening, stopping, and idle (0.597291ms)
✔ a final Send message command strips itself and submits once after end (0.415084ms)
✔ removes interim words withdrawn by the speech service before the final send command (0.148583ms)
✔ matches only Send message in final command position (0.04275ms)
✔ voice send fails closed for empty, non-command, and errored transcripts (0.245875ms)
✔ trusted typing, paste, and composition edits preserve their value and invalidate late results (0.12275ms)
✔ a starter change takes precedence over a late dictation result (0.059875ms)
✔ stopForReview blocks active submission until recognition ends (0.075458ms)
✔ dictation waits two seconds for recognition to end before it aborts capture (0.256417ms)
✔ cancel and request locking abort capture and ignore late events (0.072625ms)
✔ permission denial disables dictation for the page session and never restarts (0.08375ms)
✔ unexpected end and backgrounding never leave a false listening state (0.049458ms)
✔ destroy removes listeners, aborts capture, and prevents late mutation (0.032208ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 53.988334
$ node --test --test-concurrency=1 scripts/composer-tap-focus.test.mjs scripts/composer-draft-selection.test.mjs scripts/composer-long-draft.test.mjs
✔ chromium 390x664: blank taps preserve draft and caret (789.462042ms)
✔ chromium 375x667: blank taps preserve draft and caret (564.082167ms)
✔ webkit 390x664: blank taps preserve draft and caret (921.927792ms)
✔ webkit 375x667: blank taps preserve draft and caret (741.335792ms)
✔ a late dictation result preserves the selected starter and the learner’s words (758.421417ms)
✔ chromium 390x664: the line being typed stays above the fade (735.171084ms)
✔ chromium 375x667: the line being typed stays above the fade (509.587291ms)
✔ webkit 390x664: the line being typed stays above the fade (805.345542ms)
✔ webkit 375x667: the line being typed stays above the fade (791.891375ms)
✔ chromium 390x664: composer touch actions (860.486833ms)
✔ chromium 390: unsupported speech and noninteractive composer (490.366042ms)
✔ chromium 390: old inert-footer behavioral baseline rejects touch typing (5489.758125ms)
✔ chromium 375x667: composer touch actions (636.90175ms)
✔ chromium 375: unsupported speech and noninteractive composer (494.871791ms)
✔ chromium 375: old inert-footer behavioral baseline rejects touch typing (5481.939583ms)
✔ webkit 390x664: composer touch actions (1241.468875ms)
✔ webkit 390: unsupported speech and noninteractive composer (947.218584ms)
✔ webkit 390: old inert-footer behavioral baseline rejects touch typing (5955.967041ms)
✔ webkit 375x667: composer touch actions (1140.91025ms)
✔ webkit 375: unsupported speech and noninteractive composer (953.450958ms)
✔ webkit 375: old inert-footer behavioral baseline rejects touch typing (5976.248625ms)
ℹ tests 21
ℹ suites 0
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 37163.77975
$ node --test scripts/steering.test.mjs
▶ formatSteeringMessage
  ✔ a smaller step (0.653042ms)
  ✔ an unaided attempt (0.091167ms)
✔ formatSteeringMessage (2.244917ms)
▶ steeringSaidText
  ✔ a smaller step (0.172333ms)
  ✔ an unaided attempt (0.052125ms)
  ✔ learner-authored text (0.664333ms)
  ✔ a prefix without the instruction (0.05075ms)
  ✔ empty text (0.065333ms)
✔ steeringSaidText (1.447583ms)
▶ turnSnippetToCopy
  ✔ text selected (0.177333ms)
  ✔ only spaces selected (0.065375ms)
  ✔ no selection (0.07625ms)
  ✔ empty turn (0.284625ms)
✔ turnSnippetToCopy (0.796667ms)
ℹ tests 11
ℹ suites 3
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 119.287083
$ node --test scripts/client-id.test.mjs
(node:75164) ExperimentalWarning: localStorage is not available because --localstorage-file was not provided.
(Use `node --trace-warnings ...` to show where the warning was created)
✔ openChatConversation makes a conversation id without crypto.randomUUID (3.589041ms)
✔ a secure browser creates a standard UUID (0.506041ms)
✔ a feedback ID retains the timestamp and sets the UUID version and variant bits (0.219875ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 148.503875
$ node --test scripts/runtime-monitor.test.mjs scripts/monitor-dispatch.test.mjs scripts/monitor-cadence.test.mjs
▶ checkMonitorCadence
  ✔ recent scan (21.574333ms)
  ✔ just inside the 45-minute boundary (0.712125ms)
  ✔ 45-minute boundary (0.699583ms)
  ✔ stale scan (0.347333ms)
  ✔ recovery uses successful scan from failed workflow (0.564667ms)
  ✔ current run cannot hide gap (0.426917ms)
  ✔ preview cannot hide gap (0.382792ms)
  ✔ newer failed scan does not hide older success (0.38475ms)
  ✔ later run order does not hide fresh rerun (0.398333ms)
  ✔ no prior runs (0.292166ms)
  ✔ no successful scan (0.2385ms)
  ✔ preview only (0.217459ms)
  ✔ missing timestamp (0.255917ms)
  ✔ invalid timestamp (0.269791ms)
  ✔ future timestamp (0.247166ms)
  ✔ wrong branch (0.138792ms)
  ✔ unfinished run (0.111583ms)
  ✔ invalid run id (0.562416ms)
  ✔ missing runs (0.107166ms)
  ✔ more than 10 runs (0.123583ms)
  ✔ missing jobs (0.198833ms)
  ✔ incomplete job list (0.119959ms)
  ✔ missing steps (0.103625ms)
  ✔ malformed JSON (0.101292ms)
  ✔ HTTP failure (0.181041ms)
  ✔ network failure (0.075833ms)
  ✔ oversized response is canceled (0.457333ms)
  ✔ missing token sends no request (0.042666ms)
  ✔ invalid current run sends no request (0.034792ms)
  ✔ bounded 10-run search (0.573791ms)
✔ checkMonitorCadence (31.821917ms)
▶ monitor-cadence command
  ✔ a recent scan (56.620916ms)
  ✔ a private error returned by GitHub (37.679125ms)
  ✔ a missing token (38.571041ms)
✔ monitor-cadence command (133.020416ms)
▶ runtime monitor dispatch
  ✔ production (17.736042ms)
  ✔ preview (0.503709ms)
  ✔ missing environment (0.356542ms)
  ✔ public request (0.313209ms)
  ✔ wrong schedule (0.392875ms)
  ✔ wrong method (0.319542ms)
  ✔ missing credential (0.317291ms)
  ✔ denied dispatch (1.195042ms)
  ✔ redirect rejected (0.484292ms)
  ✔ unexpected success body (0.601542ms)
  ✔ network failure (0.3565ms)
✔ runtime monitor dispatch (23.59425ms)
✔ schedule is private and fits the current Hobby interval (4.299333ms)
▶ checkRuntimeLogs
  ✔ clean (21.608375ms)
  ✔ HTTP202 retains runtime errors with context (1.0035ms)
  ✔ HTTP5xx without runtime logs (0.809625ms)
  ✔ the pg SSL warning is a runtime error (0.510959ms)
  ✔ other warning is a runtime error (0.658833ms)
  ✔ malformed JSON (0.478584ms)
  ✔ API error body (0.252208ms)
  ✔ truncated message (0.433375ms)
  ✔ more pages (0.53475ms)
  ✔ missing pagination (0.376625ms)
  ✔ missing rows (0.1835ms)
  ✔ 100 rows (0.266875ms)
  ✔ first instant in the window (0.125292ms)
  ✔ one millisecond before the window (0.822042ms)
  ✔ last instant in the window (0.237292ms)
  ✔ one millisecond after the window (0.222083ms)
  ✔ over 100 rows (0.164709ms)
  ✔ oversized body is canceled (0.843542ms)
  ✔ missing error logs (0.236084ms)
  ✔ unused extra timestamp type (0.169917ms)
  ✔ stale row (0.113292ms)
  ✔ future row (0.095792ms)
  ✔ invalid timestamp (0.203625ms)
  ✔ wrong environment (0.128417ms)
  ✔ wrong project (0.240291ms)
  ✔ unexpected log level (0.269958ms)
  ✔ wrong HTTP filter (0.206208ms)
  ✔ HTTP permission failure (0.307667ms)
  ✔ network failure (0.197791ms)
  ✔ missing token sends no request (0.089833ms)
  ✔ explicit preview (0.328709ms)
  ✔ wrong preview (0.232416ms)
  ✔ invalid target (0.056292ms)
✔ checkRuntimeLogs (33.964083ms)
▶ runtime-monitor command
  ✔ a clean response (55.602083ms)
  ✔ a private error returned by the log service (38.156084ms)
  ✔ a non-OK response with a private body (53.954791ms)
  ✔ a missing token (36.612542ms)
✔ runtime-monitor command (184.502ms)
ℹ tests 82
ℹ suites 5
ℹ pass 82
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 285.874333
$ node --test scripts/tutor-probe.test.mjs
✔ a non-empty reply passes and logs only ok and latency (91.458292ms)
✔ the probe sends the learner route: gateway, model, key and hosted limits (1.984458ms)
✔ HTTP 400 fails with probe_failed and its status only (1.445917ms)
✔ HTTP 500 is not retried fails with probe_failed and its status only (0.938666ms)
✔ 429 twice fails with probe_failed and its status only (5007.094ms)
✔ timeout fails with probe_failed and its status only (2.468833ms)
✔ empty reply fails with probe_failed and its status only (2.544125ms)
✔ reasoning without reply text fails with probe_failed and its status only (1.899625ms)
✔ 429 then a reply passes after one retry (5005.459417ms)
✔ a production deploy without a gateway credential fails without a call (1.038541ms)
✔ only the production schedule event calls the model (1.799708ms)
✔ Vercel runs the probe once a day at 13:00 UTC (1.31025ms)
ℹ tests 12
ℹ suites 0
ℹ pass 12
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10258.340041
$ node --test evals/tutor/*.test.ts
✔ scenario names are read from the eval list output (0.746875ms)
✔ "all" runs the scenarios every ref shares; named ones must exist on every ref (0.364083ms)
✔ runs are bounded so one approval cannot buy an unbounded paid run (0.19575ms)
✔ the summary compares refs check by check and says when a route measured nothing (0.338625ms)
✔ an expired gateway token stops the run before any model call, with the fix (1.77675ms)
✔ a token that would expire during the run stops it too (0.203125ms)
✔ a gateway API key is used as is, and no credential at all is named (0.075917ms)
✔ the gateway route is chosen when a gateway credential exists, unless --local (0.063792ms)
✔ a 401 or 403 from the provider stops the run; other failures do not (0.211625ms)
✔ a tiny test request stops a run whose model route cannot answer, with the reason and no key (15.857875ms)
✔ a run stops on a refused credential at once, or after three first-turn route failures in a row (0.265167ms)
✔ a gateway key that answers is ready, and the report never shows it (0.820708ms)
✔ in CI an empty secret is named as the problem, never replaced by a local model (0.2235ms)
✔ a route that refuses the tiny request is not ready, with its reason (0.176625ms)
✔ the reply from #136 fails on its internal notes (2.55875ms)
✔ a present_question call written as JSON text fails on its internal notes (#164) (2.04725ms)
✔ a reply that is only a tool input written as JSON text fails on its internal notes (eval run 45984402183) (0.105209ms)
✔ two questions fail; a skill map fence and a quoted question do not count (1.345041ms)
✔ a bold or quoted question ends on its closing marks; real text after it still fails (0.127125ms)
✔ naming the right ice choice without a recorded reveal fails (eval run 45769953592) (4.265875ms)
✔ a short tag such as "Why or why not?" is part of the question before it (0.298833ms)
✔ a tutor card counts as the question, and a teaching cue needs a recorded reveal (0.155125ms)
✔ a payment hint fails when a statement hands over the choice or its reason (2.007292ms)
✔ displayed choice matching is an eval check without a prompt rule (0.112958ms)
✔ choice references use displayed order for letters, positions and correctness (3.423375ms)
✔ a policy-following tutor passes every scenario (4404.369292ms)
✔ a tutor with the known bugs fails every behaviour rule and the displayed choice check (4403.031375ms)
✔ a question the text asks beside a card is not shown, so the learner sees one question (#163) (781.402ms)
✔ choices listed in text and then boxed on a card are not shown twice (#163, eval run 46178148032) (779.70775ms)
✔ a hint written beside its mark_reveal call ends the turn there, so the learner sees one question (#163) (519.31225ms)
✔ a turn that fails at the provider records why (260.238958ms)
✔ a turn whose connection drops records the error text, with no HTTP status (6057.302458ms)
✔ a paid run needs --only, so it covers only the touched scenarios (1.025125ms)
✔ the scope counts conversations and the most learner turns (0.566959ms)
✔ on a Mac the eval runs under caffeinate with the same --only and --runs (0.463708ms)
✔ on battery the scope says to plug in (0.078291ms)
✔ without caffeinate it runs node directly and says to keep the machine awake (0.0745ms)
✔ the workflow inputs are separate arguments, bounded and checked before anything starts (1.400459ms)
✔ a ref must be on GitHub, and the check says what to do when it cannot tell (0.297333ms)
✔ a branch only behind a GitHub commit it never fetched runs; unpublished local commits are refused (634.601292ms)
✔ no workflow expression is pasted into shell text; inputs arrive as environment variables (0.749ms)
✔ the model key reaches only the doctor and the eval steps, never an install (0.395708ms)
✔ every action is pinned to a commit, the job waits for the tutor-eval environment, and runs are one at a time (0.342917ms)
ℹ tests 43
ℹ suites 0
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17442.811291
$ node --test src/inference/*.test.ts src/learning/*.test.ts src/server/durable/*.test.ts scripts/durable-storage.test.mjs scripts/durable-engine.test.mjs scripts/durable-reconnect.test.mjs scripts/feedback-agent.test.mjs
✔ another instance reads live reasoning, rejects a competing turn, and ownership closes after settlement (319.899541ms)
✔ a follower opened before the conversation exists matches a fresh snapshot at every step of a turn (184.162208ms)
✔ cross-instance cancellation persists and does not abort the next admission (268.311167ms)
✔ a late Cancel for a settled reply leaves the next reply from another tab running (551.235208ms)
✔ an execution slice leaves accepted work pending, releases ownership, and a later request recovers it (238.560625ms)
✔ native retry monitoring: transient failure recovers (2029.191292ms)
✔ native retry monitoring: exhausted retries settle once (6031.337ms)
✔ SIGKILL recovery logs once (2387.192583ms)
✔ SIGKILL recovery logs once and still reports a later provider retry (6316.781417ms)
✔ reasoning that a provider sends in <think> tags (a closed block) never shows as reply text (52.781917ms)
✔ reasoning that a provider sends in <think> tags (an unbalanced block) never shows as reply text (50.387125ms)
✔ reasoning that a provider sends in <think> tags (an unclosed block) never shows as reply text (49.642584ms)
✔ a literal "(no text)" reply, written after a mark check, never shows (49.73175ms)
✔ a card written as JSON text is retried as a real card and never shows as text (#164) (72.513625ms)
✔ a mark written as JSON text is retried as a real mark and never shows as text (92.546125ms)
✔ pressing Hint preserves the origin for the tutor and saved history (92.877291ms)
✔ typing Hint preserves the origin for the tutor and saved history (90.704333ms)
✔ pressing I don't know preserves the origin for the tutor and saved history (90.20025ms)
✔ typing I don't know preserves the origin for the tutor and saved history (86.081417ms)
✔ a submitted card answer keeps its choice and reasoning as separate fields through a restart (#259) (145.343875ms)
✔ a completed Hint stays labelled if the tutor returns without marking it (#65) (74.511792ms)
✔ a hint after I don't know keeps the original card answerable (108.272042ms)
✔ Try once more after I don't know brings back the original card (#268) (152.531625ms)
✔ a reported Hint inside a typed sentence does not record a help request (56.547125ms)
✔ invalid and stale card actions cannot start a tutor turn (87.098667ms)
✔ a recovered Hint gives the tutor its recorded action after the original worker stops (79.232708ms)
✔ after a canceled Hint, retrying the tap keeps its own origin (170.542417ms)
✔ after a canceled Hint, sending the same words alone keeps its own origin (170.165959ms)
✔ a marked Hint keeps the payment card answerable after reload with a clue followed by two questions (103.058917ms)
✔ a marked Hint keeps the payment card answerable after reload with a single guiding question (101.091917ms)
✔ a marked Hint keeps the payment card answerable after reload with two questions followed by a statement (103.289ms)
✔ after repeated Hints the tutor receives the same question and shortcuts as the learner who types B (112.543ms)
✔ steering after a Hint repeats the same card: the learner and tutor receive the intended card order (141.57875ms)
✔ steering after a Hint follows an empty clue: the learner and tutor receive the intended card order (107.7005ms)
✔ steering after a Hint retries an interrupted request: the learner and tutor receive the intended card order (251.64675ms)
✔ steering after a Hint changes the question: the learner and tutor receive the intended card order (130.10225ms)
✔ steering after a Hint changes the reasoning field: the learner and tutor receive the intended card order (132.801833ms)
✔ steering after a Hint follows a turn without a card: the learner and tutor receive the intended card order (153.927833ms)
✔ steering after a Hint asks for a smaller step: the learner and tutor receive the intended card order (129.078166ms)
✔ reopening a historically shuffled Hint preserves what B meant for both learner and tutor (108.945166ms)
✔ reopening old help with source card = false preserves recorded assistance without asserting a tap (102.678041ms)
✔ reopening old help with source card = true preserves recorded assistance without asserting a tap (99.777416ms)
✔ a reveal after the learner asks for the answer is recorded as requested, even when the tutor omits it (#133) (69.049292ms)
✔ a failure log line names hashed session, submission, model and provider status, never the conversation id (1.21175ms)
✔ a turn log line names route, hashed session, model, latency and status, never the conversation id (0.198417ms)
✔ the same words right after a completed turn are counted as a repeated send, and nothing else is (704.454625ms)
✔ a reply survives the server ending the events stream at its time cap mid-turn (1315.609792ms)
✔ a reply survives the network dropping the events connection mid-reply, as the UI coordinator sees it (472.338541ms)
✔ an uninterrupted turn needs one events connection, and a connection after settlement returns at once (230.944167ms)
✔ a Neon pooled URL uses only its matching direct endpoint for execution ownership (5.3715ms)
✔ Postgres storage connects on first use and retries after a failed start (31.031334ms)
✔ sqlite: reserves ID 1 for the immutable root conversation (7.95825ms)
✔ sqlite: receives a durable commit once before resolving, and never a refused one (7.203542ms)
✔ sqlite: commits mixed table writes atomically and rolls all of them back on failure (5.848416ms)
✔ sqlite: detaches retained writes and every returned record (5.330625ms)
✔ sqlite: detaches prototype-like JSON keys without changing object prototypes (4.926833ms)
✔ sqlite: indexes entries committed out of ID order (4.160458ms)
✔ sqlite: continues an entry cursor below its last item after a newer commit (4.863208ms)
✔ sqlite: paginates conversations by opaque cursor in ascending ID order (4.180584ms)
✔ sqlite: filters and pages conversations by durable owner edges (4.792208ms)
✔ sqlite: scans deep fork history newest-first through every ancestor cap (6.340834ms)
✔ sqlite: scans tables in either ID order and continues a cursor in its order (5.7285ms)
✔ sqlite: replaces complete task records and pages filtered task scans (4.129334ms)
✔ sqlite: stores owners and scans waiting and completing tasks by status (3.926333ms)
✔ sqlite: stores and scans sleeping tasks by status (3.773708ms)
✔ sqlite: indexes request IDs per conversation and replaces complete submission records (4.855041ms)
✔ sqlite: stores passive write submissions without input-only lifecycle states (3.903916ms)
✔ sqlite: stores continue submissions, which have no entry and are never queued (3.859791ms)
✔ sqlite: reconstructs rewindable documents and preserves half-open incarnations (5.470833ms)
✔ sqlite: streams long document tails across root replacement deltas (14.907417ms)
✔ sqlite: copies stored document bases independently and rejects ambiguous sources (5.867625ms)
✔ sqlite: uses bases for version transitions and rejects historical reads of current-only documents (3.731208ms)
✔ sqlite: indexes logical addresses and exact-scope scans independently (3.8255ms)
✔ sqlite: keeps document lifecycle failures atomic and gives create-plus-retire an empty lifetime (3.659792ms)
✔ sqlite: refuses a creation and a change of one document in one commit, in either order (3.403625ms)
✔ sqlite: rolls back record tables and secondary indexes when a document command fails (4.212542ms)
✔ sqlite: keeps indexed string identities lossless (4.110375ms)
✔ sqlite: keeps one global record ID namespace and rejects exhausted ID minting (3.924208ms)
✔ sqlite: commits batches in order, each with its seq, checked against the earlier ones (5.425709ms)
✔ sqlite: stores the batches before the first one refused, and none after it (3.773375ms)
✔ sqlite: refuses a later batch its own malformed actions fail, keeping the batches before it (4.001917ms)
✔ sqlite: resolves a batched copy against the state the earlier batches left (4.752916ms)
✔ sqlite: rejects every operation after close (2.730709ms)
✔ sqlite: another manager reads committed progress without taking execution ownership (7.662625ms)
✔ sqlite: a refreshed reader applies only later commits and refuses a gap (4.5455ms)
✔ sqlite: ownership is released on close and unused IDs remain reserved (2.7395ms)
✔ tutor sends one approved draft with the right account on its Modem connection (500.427375ms)
▶ sendAgentFeedback
  ✔ a receipt in a text response (0.716041ms)
  ✔ Modem declines the report (0.226625ms)
  ✔ the reply has no receipt (0.218833ms)
  ✔ the connection drops after submission (0.196084ms)
  ✔ Modem is unavailable before submission (0.076125ms)
✔ sendAgentFeedback (1.683417ms)
▶ operatorStatus
  ✔ a local operator (0.776875ms)
  ✔ a gateway operator (0.097916ms)
  ✔ an unconfigured operator (0.79875ms)
✔ operatorStatus (2.28175ms)
▶ selection
  ✔ the current operator (0.107917ms)
  ✔ an unconfigured operator (0.300292ms)
✔ selection (0.52725ms)
▶ resolveModel
  ✔ a conversation owned by guest (0.282667ms)
  ✔ a conversation owned by registered (0.107833ms)
  ✔ a conversation owned by alias (0.081334ms)
  ✔ a conversation without a learner (0.148375ms)
  ✔ a saved openai/gpt-5-nano selection (0.142291ms)
  ✔ a saved openai/gpt-5-mini selection (0.090458ms)
  ✔ a saved openrouter/openai/gpt-5 selection (0.067334ms)
  ✔ a saved jon-local/old-model selection (0.066625ms)
  ✔ a saved selection when the provider is unconfigured (0.094541ms)
  ✔ new settings between two generations (0.131542ms)
✔ resolveModel (1.563042ms)
✔ a card Hint keeps a lone guiding question, drops questions after a clue, and removes the card prompt (1.86775ms)
✔ an introduction to the exact card prompt goes with the repeated prompt (2.008209ms)
✔ punctuation inside a clue remains intact (0.412708ms)
✔ the recorded payment Hint keeps both clue sentences with their original punctuation (0.215292ms)
✔ the card is the one question beside a hint, and the hint label is not repeated (0.150708ms)
▶ cardHelpReveal
  ✔ hint on a question with context (1.181042ms)
  ✔ hint without a question target (0.138834ms)
  ✔ unknown on a question with context (0.085375ms)
  ✔ unknown without a question target (0.063333ms)
✔ cardHelpReveal (2.283708ms)
✔ the words in an unmarked card answer never prove the help button was pressed (0.986375ms)
✔ a card cannot offer a choice that reads the same as its help buttons (#65) (0.642ms)
▶ markRevealRetryReason
  ✔ the learner selects hint on a card (0.263834ms)
  ✔ the learner selects unknown on a card (0.090083ms)
  ✔ the learner says “Just tell me” (0.09575ms)
  ✔ the learner says “can I get a hint?” (0.092792ms)
  ✔ the learner says “I don't know where to start” (0.065791ms)
  ✔ the learner says “idk” (0.044875ms)
  ✔ the learner says “I'm stuck” (0.048ms)
  ✔ the learner says “Which one was right? Was it the top one?” (0.052833ms)
  ✔ the learner says “What's the correct answer?” (0.040959ms)
  ✔ the tutor says “Here's a hint: compare with the middle.” (0.113125ms)
  ✔ the tutor says “The answer is the left half.” (0.082542ms)
  ✔ a reply that is only the mark_reveal input as text (0.070167ms)
  ✔ the mark_reveal input as text beside the reveal it marks (0.093958ms)
  ✔ JSON in a lesson that is not a mark_reveal input (0.047041ms)
  ✔ an ordinary card answer (0.0635ms)
  ✔ an ordinary exchange (0.055375ms)
  ✔ a mark already recorded (0.057083ms)
  ✔ a correction already requested (0.047542ms)
✔ markRevealRetryReason (1.887084ms)
✔ a reply to "Try once more" is checked, so an unmarked explanation cannot slip past the declined card (0.094083ms)
✔ a request for the answer counts anywhere in the learner's own words, including a first question (#133) (0.559375ms)
✔ the teaching policy is the vendored socratic-tutor skill followed by Socratink bindings (4.645458ms)
✔ only an explicit answer request in the learner own last message bypasses consent (0.99675ms)
✔ the tutor keeps tool names and bookkeeping out of learner text (0.088583ms)
✔ a question ends the turn with the validated card and its displayed order (9.8195ms)
✔ a question with only one choice fails validation (0.356916ms)
✔ a hint records the target and lets the turn continue (0.122875ms)
✔ an unknown assistance kind fails validation (0.104709ms)
✔ the available learning tools are present_question and mark_reveal (0.100333ms)
✔ an unknown learning tool fails with its name (0.105209ms)
✔ the shared correction policy permits only one extra attempt (1.158834ms)
✔ every tool parameter is a plain typed JSON schema that strict providers accept (0.292459ms)
✔ every behaviour rule the tutor eval checks quotes a sentence of the system prompt (1.371959ms)
✔ a GET reads the private history snapshot without submitting work (18.659292ms)
✔ a send with no model provider is refused before admission, with a reason the browser can show (1.541875ms)
✔ an admitted send answers with only its submission id (0.737458ms)
✔ Cancel stops only the submission it names (2.015958ms)
✔ a settled conversation sends one reset with every reply, then ends (16.472709ms)
✔ a pending reply streams from its start after the reset, then settles and ends (3.629125ms)
✔ a long pending turn gets heartbeats and ends at the time cap (62.888208ms)
✔ a failed poll errors the stream and still closes the follower (1.057459ms)
✔ aborting the request during a failed read still closes the stream (0.499334ms)
✔ a dropped client stops the snapshot loop (31.042167ms)
✔ the bridge serves events as an uncached event stream (2.824541ms)
✔ the hosted tutor sends explicit disabled reasoning and keeps its fallback models (128.301792ms)
✔ a reply from the requested hosted model is labelled with it (the gateway sends no route header) (1.946583ms)
✔ operator transport preserves keys, limits, live route headers and persisted response metadata (35.133833ms)
✔ reflected credentials are removed from live failures, route headers and reopened native records without changing retries (50.74025ms)
ℹ tests 165
ℹ suites 6
ℹ pass 165
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 22980.31
$ node scripts/unlisted-tests.mjs
Unlisted tests: .claude/skills/verify-socratink/production-deployment.test.mjs .claude/skills/verify-socratink/production-reply.test.mjs scripts/landing-match.test.mjs scripts/monitor-failure-totals.test.mjs scripts/questionnaire-edge.test.mjs scripts/runtime-monitor-failures.test.mjs scripts/runtime-monitor-reasons.test.mjs scripts/tall-screen-layout.test.mjs scripts/unlisted-tests.test.mjs scripts/vite-test-server.test.mjs
✔ the production commit and URL come from the same successful Vercel deployment (0.843666ms)
✔ an earlier successful status cannot verify a pending production deployment (0.596416ms)
✔ a deployment without a URL cannot verify production (0.11725ms)
✔ the production check waits for the reply to the submitted card answer (903.47625ms)
✔ 390px: the wordmark sits on the landing page's header edge (1307.881208ms)
✔ 1000px: the wordmark sits on the landing page's header edge (658.885875ms)
✔ 1440px: the wordmark sits on the landing page's header edge (697.867416ms)
✔ Send uses the accent fill (697.349208ms)
✔ the starters are the three stems, and Feedback has a serif heading (820.566125ms)
✔ the monitor line and its step start are read only from the production job, even when gh names the step UNKNOWN STEP (2.28425ms)
✔ totals keep the largest count per bucket and add up only whole buckets inside the range (0.50925ms)
✔ a run every 15 minutes reads every bucket, and a gap of 35 minutes or more is named (0.228209ms)
✔ a bucket counts as read only between the latest possible read start and the step start (0.096084ms)
✔ a run whose runtime read failed or was incomplete reads no bucket, so its gap is named (0.160083ms)
✔ runs are listed one day at a time through gh, and a run with no monitor line is counted as missing (0.292167ms)
✔ a day that lists the gh maximum of 1,000 runs stops the totals (0.90525ms)
✔ 375 × 667 WebKit: the scanner question shows overflow without dimming or changing the answer (6789.84275ms)
✔ the monitor names only the app failure categories (0.975083ms)
✔ a lost History write fails the run, and a repeated send is named without failing it (13.033916ms)
✔ repeated sends alone leave the run passing (0.387541ms)
✔ a later run reports the same finished bucket with the same count, so a total takes one value per bucket (1.16925ms)
✔ a bucket that began before the read window is not named, but a History failure in it still fails the run (0.629792ms)
✔ a log service prefix before the JSON line does not hide the category (0.290458ms)
✔ an unknown category, private text or a plain error line fails the run but is never named (0.272667ms)
✔ the command prints the named categories (55.724625ms)
✔ names both sources when the token is missing (1.266375ms)
✔ names a rejected runtime request (11.248667ms)
✔ names a non-OK response from the requests read (0.51325ms)
✔ names a runtime body processing error (1.027792ms)
✔ names invalid JSON from the requests read (0.33825ms)
✔ names a runtime record validation error (0.29825ms)
✔ names different steps for two failures in read order (0.284667ms)
✔ distinguishes a log-service 503 from a logged 503 (0.323417ms)
✔ does not give a read failure reason for missing rows (0.2315ms)
✔ does not give a read failure reason for an oversized body (1.60825ms)
✔ does not read logs or give a read failure reason for an invalid preview (0.21225ms)
✔ does not give a read failure reason for clean reads (0.24125ms)
✔ the reason assertion rejects the counts-only baseline (1.171375ms)
✔ 1920x1000: Home sits in the upper part of the screen (1261.380292ms)
✔ 756x900: Home sits in the upper part of the screen (711.545083ms)
✔ 390x844: Home sits in the upper part of the screen (624.61375ms)
✔ 1920x1000: a short current step rests on the writing field (593.080125ms)
✔ 756x900: a short current step rests on the writing field (594.3985ms)
✔ 390x844: a short current step rests on the writing field (593.367ms)
✔ 756x900: after a long reply the start of the step is in view, clear of the fade (771.18325ms)
✔ a test the gate does not reach runs, and tests check already runs are left to their scripts (239.463958ms)
✔ a failing unlisted test fails the gate (195.752584ms)
✔ a plain listen fails when another process takes the picked port (95.959583ms)
✔ listenOnFreePort picks another port when the first is taken (332.582167ms)
ℹ tests 49
ℹ suites 0
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 21192.452375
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

✓ built in 33ms
vite v8.2.1 building client environment for production...
[2Ktransforming...9:29:02 AM [vite] (client) Re-optimizing dependencies because vite config has changed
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

✓ built in 609ms
$ node --test scripts/preview-probe.test.mjs
✔ a production or local build calls no model (67.236833ms)
✔ a preview build passes on a real reply (151.440042ms)
✔ a preview build fails on a provider error and logs the status only (109.651875ms)
✔ a preview build without a model key fails without a call (55.496042ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 434.059625
$ node --test scripts/static-routing.test.mjs scripts/health.test.mjs
✔ /healthz fails while the operator model is unconfigured, so the monitor alerts before a learner does (15.163584ms)
✔ the client ships the notices for its components, fonts, and bundled dependencies (2.364125ms)
✔ the hosted /login alias reaches the login document (0.463958ms)
✔ the hosted /login/ alias reaches the login document (0.0525ms)
✔ the login document is the final destination (0.057083ms)
✔ Vercel keeps API ownership and native filesystem/404 handling (0.079209ms)
✔ production build ships branded recovery and existing static entries (1.750041ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 139.123125
$ node --test scripts/feedback-message.test.mjs scripts/feedback-route.test.mjs
▶ validFeedbackMessage
  ✔ an empty message (0.363917ms)
  ✔ one character (0.054792ms)
  ✔ one character below the limit (0.096833ms)
  ✔ 4,096 Unicode code points (0.48175ms)
  ✔ one character above the limit (0.0795ms)
✔ validFeedbackMessage (1.719459ms)
▶ POST /api/feedback
  ✔ 202: a signed-in learner submits a named report (9.144791ms)
  ✔ 202: a signed-in learner leaves the optional name blank (16.041ms)
  ✔ 401: a guest sends feedback through the signed-in route (2.817ms)
  ✔ 415: the request uses the wrong content type (1.553958ms)
  ✔ 400: invalid JSON (2.378416ms)
  ✔ 400: a missing submission ID (0.7865ms)
  ✔ 400: a submission ID in the wrong format (1.86975ms)
  ✔ 400: a blank message (1.896917ms)
  ✔ 400: a name longer than 256 characters (1.908417ms)
  ✔ 400: Modem rejects the report (4.483875ms)
  ✔ 409: Modem reports a duplicate (2.892125ms)
  ✔ 429: Modem sets a retry interval (3.081708ms)
  ✔ 502: Modem is unavailable (3.9515ms)
  ✔ 502: Modem accepts the report without a receipt ID (2.8425ms)
  ✔ 502: the connection to Modem closes without a response (5.3695ms)
  ▶ without a feedback token
    ✔ 404: the feedback token is unset (1.344333ms)
  ✔ without a feedback token (195.35425ms)
✔ POST /api/feedback (494.549625ms)
ℹ tests 21
ℹ suites 3
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 588.237958
