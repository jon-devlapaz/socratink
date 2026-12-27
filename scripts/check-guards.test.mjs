import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { countBreaks, findBreaks, newBreaks, rules, treeRules } from './check-guards.mjs';
import * as ci from './guards/ci.mjs';
import * as code from './guards/code.mjs';
import * as screens from './guards/screens.mjs';

const S = 'src/server/a.ts';
const L = 'src/learning/a.ts';
const U = 'src/ui/a.tsx';
const C = 'src/ui/a.css';
const H = 'src/ui/a.html';
const W = '.github/workflows/ci.yml';
// Split, so vite-test-server.test.mjs doesn't read these samples as a server that this file starts.
const vite = `'${'vi'}te'`;
/** [file, the line that reached learners, the line that replaced it]. Both come from the fix, cut to what the rule reads. */
const past = {
	...screens.past, ...code.past, ...ci.past,
	'hidden-failure': [
		[S, 'const known = await Promise.race([read.catch(() => undefined), late]);', 'const known = await Promise.race([read.then((value) => ({ ok: true, value }), (error) => ({ ok: false, error })), late]);'],
		[S, "if (!graded.ok) return { grade: 'failed' };", "if (!graded.ok) return { grade: 'failed', problems: graded.problems };"],
		[S, 'void ready.catch(() => {});', 'await ready;'],
		['src/ui/room-lab-page.ts', 'send().then((response) => response.ok ? response.json() : undefined);', 'send().then((response) => response.ok || response.status === 400 ? response.json() : refuse(response));'],
	],
	'lost-reason': [
		['api/a.ts', "try { await send(); } catch { console.error('runtime_monitor_dispatch_failed'); }", "try { await send(); } catch (error) { console.error('runtime_monitor_dispatch_failed', error.status); }"],
		[S, 'judge().catch(() => { options.logJudged({ judged: { error: true } }); });', 'judge().catch((error) => { options.logJudged({ judged: { error: String(error) } }); });'],
	],
	'storage-can-throw': [
		['src/ui/sound-cues.ts', 'const on = localStorage.getItem(key);', 'let on; try { on = localStorage.getItem(key); } catch { on = null; }'],
		['src/ui/404.html', '<script>(function () { var stored = localStorage.getItem(key); })()</script>', '<script>(function () { try { var stored = localStorage.getItem(key); } catch {} })()</script>'],
	],
	'kept-failure': [[S, 'const ensure = () => (ready ??= client.query(CREATE_TABLES_SQL).then(() => undefined));', 'const ensure = setupOnce(() => client.query(CREATE_TABLES_SQL));']],
	'unowned-connection': [
		[S, 'const pool = new Pool({ connectionString });', 'const pool = postgresPool(connectionString);'],
		[S, 'const database = new DatabaseSync(filename);', 'const database = new DatabaseSync(filename, { timeout: 5000 });'],
	],
	'press-with-no-answer': [['src/ui/openai-key.ts', "root.addEventListener('submit', async () => { const response = await save(); if (!response.ok) say(); });", "root.addEventListener('submit', async () => { try { await save(); } catch { say(); } });"]],
	'unknown-learner': [[S, 'type Options = { authDb?: AuthDb };', 'type Options = { authDb: AuthDb };'], [S, 'type Options = { userId: string | undefined };', 'type Options = { userId: string };']],
	'left-from-last-turn': [[S, "const lastText = new Map<string, string>();\nlastText.set(id, text);", "const lastText = new Map<string, string>();\nlastText.set(id, text);\nlastText.delete(id);"]],
	'help-left-out': [[S, 'await gradeAnswer(complete, { map, checks, reveals: [], answer });', 'await gradeAnswer(complete, { map, checks, reveals: revealsBefore(snapshot, index), answer });']],
	'open-quote-in-prompt': [[L, 'const prompt = `Learner\'s answer: """\n${answer}\n"""`;', 'const prompt = `Learner\'s answer: """\n${fenced(answer)}\n"""`;']],
	'raw-error-shown': [
		['src/ui/chat-surface.ts', "return error instanceof Error ? error.message : 'Unable to get a reply.';", "return error instanceof ChatApiError ? error.message : 'The reply could not finish.';"],
		['src/ui/client/a.ts', 'super(`Request failed with status ${status}.`);', "super('Check your connection and try again.');"],
	],
	'stream-left-open': [['src/ui/client/a.ts', 'const reader = body.getReader(); for (;;) await reader.read();', 'const reader = body.getReader(); try { await reader.read(); } finally { await reader.cancel(); }']],
	'blank-setting': [['src/inference/a.ts', 'const url = environment.JON_LOCAL_BASE_URL ?? defaultUrl;', 'const url = environment.JON_LOCAL_BASE_URL?.trim() || defaultUrl;']],
	'loose-number': [[S, 'const attempts = Number.parseInt(header, 10);', 'const attempts = /^\\d+$/.test(header) ? Number(header) : undefined;']],
	'private-address': [['src/config/a.ts', "const url = 'http://100.68.12.4:8080/v1';", 'const url = environment.LOCAL_URL;']],
	'secure-page-only': [['src/ui/client/a.ts', 'const id = crypto.randomUUID();', 'const id = randomId();']],
	'phone-quote': [[L, "const noIdea = /\\bi (?:don'?t|do not) know\\b/i;", "const noIdea = /\\bi (?:don['’]?t|do not) know\\b/i;"]],
	'hover-only-hint': [[U, 'const key = <button title="Dictate, say “Send message” to send">x</button>;', 'const key = <button aria-label="Dictate"><span>Say “Send message” to send</span></button>;']],
	'shortcut-eats-keys': [[U, 'function pick(event) { const letter = event.key.toUpperCase(); choose(letter); }', 'function pick(event) { if (event.metaKey || event.ctrlKey || event.altKey) return; choose(event.key.toUpperCase()); }']],
	'inside-words': [
		['src/ui/client/a.ts', "const line = 'Admission and settlement are still unknown. Recheck later or start over.';", "const line = 'Socratink can’t tell yet if your message arrived. Check again.';"],
		[U, 'const line = <p>Modem accepted your feedback.</p>;', 'const line = <p>Thank you. Your feedback is sent.</p>;'],
		[L, "const steps = { own: 'Recalled with no prompt' };", "const steps = { own: 'Recalled with no hint' };"],
	],
	'claim-about-learner': [
		[U, "const why = 'You just read it.';", "const why = 'A lesson was on this screen.';"],
		[U, "const line = 'Answer from memory, without help.';", 'const line = memoryLine(room);'],
	],
	'limit-in-words': [[U, 'const line = `You’ve had ${guestTurnLimit} turns. Sign in to keep learning.`;', 'const line = `You’ve had ${used} turns. Sign in to keep learning.`;']],
	'late-screen-change': [[U, 'async function start() { await link(room); switchConversation(next); }', 'async function start() { await link(room); if (!wanted()) return; switchConversation(next); }']],
	'sent-for-learner': [[U, 'ready.then(() => { form.requestSubmit(); });', "key.addEventListener('click', () => form.requestSubmit());"]],
	'typed-or-not': [['src/ui/dictation.ts', 'if (!event.isTrusted) return;', 'if (input.value === lastWritten) return;']],
	'model-copies-text': [[L, "const note = 'Then end your reply with exactly this question, word for word: ';", "const note = 'Do not write the next question. Socratink shows it under your reply.';"]],
	'model-words-as-id': [[S, 'if (permission?.target !== reveal.target) ask();', 'if (!permission) ask();']],
	'layout-in-motion': [[C, '.stage { transition-property: padding-bottom, padding-top; }', '.stage { transition-property: opacity; }']],
	'track-too-wide': [[C, '.row { grid-template-columns: auto 1fr auto; }', '.row { grid-template-columns: auto minmax(0, 1fr) auto; }']],
	'long-word-runs-out': [
		[C, '.turn p { white-space: pre-wrap; }', '.turn p { white-space: pre-wrap; overflow-wrap: anywhere; }'],
		[C, 'h2 { overflow-wrap: break-word; }', 'h2 { overflow-wrap: anywhere; }'],
	],
	'page-taller-than-phone': [[C, 'body { min-height: 100vh; }', 'body { min-height: 100dvh; }']],
	'comment-in-selector': [[C, 'html,\nbody/* one paper card */\n.login-page { overflow: auto; }', 'html,\nbody { overflow: auto; }\n/* one paper card */\n.login-page { color: inherit; }']],
	'unseen-but-focusable': [[C, '.dock { opacity: 0; pointer-events: none; }', '.dock { opacity: 0; pointer-events: none; visibility: hidden; }']],
	'faint-focus': [[C, '.key:focus-visible { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 24%, transparent); }', '.key:focus-visible { outline: 2px solid var(--accent); }']],
	'key-height-fixed': [[C, '.ink-key::before { height: 36px; }', '.ink-key::before { min-height: 36px; }']],
	'late-page-change': [[C, '::view-transition-new(root) { animation: 200ms ease-out 60ms both fade; }', '::view-transition-new(root) { animation: 200ms ease-out both fade; }']],
	'live-before-script': [[H, '<button aria-label="Send message" type="submit">', '<button aria-label="Send message" type="submit" disabled>']],
	'test-reads-source': [['scripts/a.test.mjs', "assert.match(await readFile(new URL('../src/ui/chat-surface.ts', import.meta.url), 'utf8'), /x/);", "const { open } = await import('../src/ui/chat-surface.ts');"]],
	'port-race': [['scripts/a.test.mjs', `import { createServer } from ${vite}; await (await createServer()).listen();`, `import { createServer } from ${vite}; await listenOnFreePort(await createServer());`]],
	'impatient-test': [['scripts/a.test.mjs', 'page.setDefaultTimeout(3000);', 'page.setDefaultTimeout(15_000);']],
	'eval-sleeps': [['evals/tutor/run.ts', 'await delay(250);', 'await waitUntil(() => graded);']],
	'network-step': [[W, 'jobs:\n    steps:\n      - name: Browser\n        run: pnpm exec playwright install --with-deps chromium\n', 'jobs:\n    steps:\n      - name: Browser\n        timeout-minutes: 3\n        run: pnpm exec playwright install --with-deps chromium\n']],
	'typed-input-as-ref': [[W, '          ref: ${{ inputs.ref }}', '          ref: ${{ steps.resolve.outputs.sha }}']],
	'old-run-goes-on': [[W, 'on:\n  pull_request:\njobs:', 'on:\n  pull_request:\nconcurrency:\n  group: ci\njobs:']],
};
/** The same for rules that read more than one file. */
const pastTrees = {
	...screens.pastTrees, ...code.pastTrees, ...ci.pastTrees,
	'undefined-token': [{ [C]: '.card { background: var(--grain-blend); }' }, { [C]: ':root { --grain-blend: normal; } .card { background: var(--grain-blend); }' }],
	'sheet-not-loaded': [{ [C]: '.a {}' }, { [C]: '.a {}', 'src/ui/main.ts': "import './a.css';" }],
	'class-with-no-style': [{ [U]: 'const orb = <img className="living-ink-poster" />;' }, { [U]: 'const orb = <img className="living-ink-poster" />;', [C]: '.living-ink-poster { width: 100%; }' }],
	'hidden-shows': [{ [C]: '.key { display: flex; }' }, { [C]: '.key { display: flex; } [hidden] { display: none !important; }' }],
	'page-setup': [
		{ [H]: '<html data-theme="dark"><meta name="viewport" content="width=device-width">', [C]: '.a { padding: env(safe-area-inset-top); }' },
		{ [H]: '<html><meta name="viewport" content="width=device-width, viewport-fit=cover"><script>%SOCRATINK_THEME_STORAGE_KEY%</script>', [C]: '.a { padding: env(safe-area-inset-top); }' },
	],
	'same-words-twice': [
		{ [U]: "const a = 'Answering in practice can move your check.';", [L]: "const b = 'Answering in practice can move your check.';" },
		{ [U]: "import { practiceLine } from '../learning/a.ts';", [L]: "export const practiceLine = 'Practice won’t move your check.';" },
	],
	'route-not-hosted': [{ 'src/app.ts': "app.get('/healthz', ok);", 'vercel.json': '{}' }, { 'src/app.ts': "app.get('/healthz', ok);", 'vercel.json': '{ "rewrites": [{ "source": "/healthz" }] }' }],
	'hosting-basics': [{ 'vercel.json': '{}' }, { 'vercel.json': '{ "value": "immutable" }', 'src/ui/404.html': '' }],
	'feature-off-in-ci': [{ [U]: 'const on = import.meta.env.VITE_FEEDBACK;', [W]: 'env:' }, { [U]: 'const on = import.meta.env.VITE_FEEDBACK;', [W]: 'env:\n  VITE_FEEDBACK: synthetic' }],
};
const broken = (rule, files) => findBreaks(new Map(Object.entries(files))).filter((each) => each.rule === rule);

test('every rule fails on the code that reached learners and passes on its fix', () => {
	assert.deepEqual(Object.keys(past).sort(), Object.keys(rules).sort());
	assert.deepEqual(Object.keys(pastTrees).sort(), Object.keys(treeRules).sort());
	for (const [rule, pairs] of Object.entries(past)) for (const [file, bad, good] of pairs) {
		assert.ok(broken(rule, { [file]: bad }).length, `${rule} misses: ${bad}`);
		assert.deepEqual(broken(rule, { [file]: good }), [], `${rule} stops the fix: ${good}`);
	}
	for (const [rule, [bad, good]] of Object.entries(pastTrees)) {
		assert.ok(broken(rule, bad).length, `${rule} misses its past break`);
		assert.deepEqual(broken(rule, good), [], `${rule} stops the fix`);
	}
});

test('every rule says what a learner or Jon saw, and what to do', () => {
	for (const [name, { stops, fix }] of Object.entries({ ...rules, ...treeRules })) assert.ok(stops && fix, name);
});

test('a guard-ok comment that names the rule lets one line through, and no other rule', () => {
	const line = 'void ready.catch(() => {});';
	assert.deepEqual(broken('hidden-failure', { [S]: `// guard-ok: hidden-failure the caller awaits it too\n${line}` }), []);
	assert.equal(broken('hidden-failure', { [S]: `// guard-ok: loose-number\n${line}` }).length, 1);
});

test('a file may keep the breaks it is known for, and not one more', () => {
	const files = (count) => findBreaks(new Map([[S, 'void ready.catch(() => {});\n'.repeat(count)]]));
	const known = countBreaks(files(2));
	assert.deepEqual(newBreaks(files(2), known), []);
	assert.deepEqual(newBreaks(files(1), known), []);
	assert.equal(newBreaks(files(3), known).length, 3);
});

test('the list of older breaks names only rules that exist', () => {
	const known = JSON.parse(readFileSync(new URL('./guards-known.json', import.meta.url), 'utf8'));
	for (const rule of Object.keys(known)) assert.ok(rules[rule] ?? treeRules[rule], rule);
});
