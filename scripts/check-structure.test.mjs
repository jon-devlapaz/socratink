import assert from 'node:assert/strict';
import test from 'node:test';
import { findProblems } from './check-structure.mjs';

const before78 = `import pg from 'pg';
export function postgresLog(connectionString) {
	const pool = new pg.Pool({ connectionString });
	const ready = initialize();
	void ready.catch(() => {});
	async function initialize() {
		const client = await pool.connect();
		await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['socratink_pi:schema-init']);
		await client.query(\`CREATE SCHEMA IF NOT EXISTS socratink_pi;\`);
	}
}`;

const before80 = `import { DatabaseSync } from 'node:sqlite';
export type AuthPgClient = { query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }> };
const CREATE_TABLES_SQL = \`CREATE TABLE IF NOT EXISTS socratink_users (id TEXT PRIMARY KEY)\`;
export function createPostgresAuthDb(client: AuthPgClient) {
	let ready: Promise<void> | undefined;
	const ensure = () => (ready ??= client.query(CREATE_TABLES_SQL).then(() => undefined));
}`;

const fixed = `import type { AuthPgClient } from './auth-db.ts';
import { setupOnce } from './setup-once.ts';
const CREATE_SQL = \`CREATE TABLE IF NOT EXISTS socratink_conversations (id TEXT PRIMARY KEY)\`;
export function createPostgresConversationIndex(client: AuthPgClient) {
	const ensure = setupOnce(() => client.query(CREATE_SQL));
}`;

const sqliteOnly = `import { DatabaseSync } from 'node:sqlite';
new DatabaseSync(':memory:').exec('CREATE TABLE IF NOT EXISTS t (id TEXT)');`;

test('postgres-setup-retries fails on the code behind #78 and #80 and names the fix', () => {
	const problems = findProblems([
		{ file: 'src/server/durable/storage-postgres.ts', text: before78 },
		{ file: 'src/server/auth-db.ts', text: before80 },
	]);
	assert.equal(problems.length, 2);
	for (const problem of problems) assert.match(problem, /\[postgres-setup-retries\].*setupOnce\(\) from src\/server\/setup-once\.ts/);
});

test('postgres-setup-retries passes setup through setupOnce, SQLite-only stores and tests', () => {
	assert.deepEqual(findProblems([
		{ file: 'src/server/conversation-index.ts', text: fixed },
		{ file: 'src/server/local-store.ts', text: sqliteOnly },
		{ file: 'src/server/durable/provider.test.ts', text: before80 },
	]), []);
});

const pastLeakFixes = {
	'#25 marker in the UI': `const internalAssistantMarkersPattern = /^(?:«[A-Z][A-Z0-9_]*»\\s*)+/u;`,
	'#117 think tags in the projection': `const closed = raw.lastIndexOf('</think>');`,
	'#117 think tags as a regex': `inline = inline.replaceAll(/<\\/?think>/g, '').trim();`,
	'#116 tool names in the UI': `const internalToolNamePattern = /\\b(?:mark_reveal|present_question)\\b/u;`,
	'#131 "(no text)" in the projection': `if (/^\\(no text\\)$/i.test(text.trim())) text = '';`,
	'#136 reveal notes in the UI': `const revealNotePattern = /\\b(?:no reveal|no answer shown)\\b/iu;`,
};

test('learner-text-owner fails on each past leak fix written outside the owner and names the fix', () => {
	for (const [name, text] of Object.entries(pastLeakFixes)) {
		const problems = findProblems([{ file: 'src/ui/live-reply.ts', text }]);
		assert.equal(problems.length, 1, name);
		assert.match(problems[0], /\[learner-text-owner\].*src\/learning\/learner-text\.ts/, name);
	}
});

test('learner-text-owner passes the owner, prompts that say "no text", and tests', () => {
	assert.deepEqual(findProblems([
		{ file: 'src/learning/learner-text.ts', text: Object.values(pastLeakFixes).join('\n') },
		{ file: 'src/learning/mark-reveal.ts', text: 'const prompt = `Call ${revealToolName} now and write no text.`;' },
		{ file: 'src/ui/live-reply.test.ts', text: pastLeakFixes['#25 marker in the UI'] },
		{ file: 'src/ui/markdown.ts', text: "const quote = text.replace(/[«»]/g, '\"');" },
	]), []);
});

test('hover-on-pointer-only fails on a bare :hover rule and names the fix', () => {
	const problems = findProblems([{ file: 'src/ui/history.css', text: '#history-list button:hover {\n\tbackground: red;\n}' }]);
	assert.equal(problems.length, 1);
	assert.match(problems[0], /\[hover-on-pointer-only\].*@media \(hover: hover\)/);
	assert.equal(findProblems([{ file: 'src/ui/x.css', text: '.a:is(:hover, :focus-visible) .b { color: red; }' }]).length, 1);
});

test('hover-on-pointer-only passes gated hover, the media query itself, and non-UI CSS', () => {
	assert.deepEqual(findProblems([
		{ file: 'src/ui/history.css', text: '@media (hover: hover) and (pointer: fine) {\n\t#history-list button:hover { background: red; }\n}' },
		{ file: 'src/ui/x.css', text: '/* :hover lives below */\n.a:focus-visible { color: red; }\n.b:active { scale: 0.97; }' },
		{ file: 'docs/x.css', text: 'a:hover { color: red; }' },
	]), []);
});

test('no-side-stripe fails on a teal bar down one side of a row, and names the fix', () => {
	for (const text of ['.pick:has(:checked) { box-shadow: inset 2px 0 0 var(--accent); }',
		"#history-list button[aria-current='true'] { border-inline-start-color: var(--accent); }",
		'.x { border-left: 3px solid var(--accent); }']) {
		const problems = findProblems([{ file: 'src/ui/x.css', text }]);
		assert.equal(problems.length, 1, text);
		assert.match(problems[0], /\[no-side-stripe\].*12px corners/);
	}
	assert.deepEqual(findProblems([{ file: 'src/ui/x.css', text: '.pick { border-radius: 0.75rem; background: color-mix(in srgb, var(--accent) 9%, var(--paper)); box-shadow: 0 1px 2px rgb(0 0 0 / 0.1); }' }]), []);
});

test('env-behind-config fails on env read in the UI, the teaching policy or model routing, and names the fix', () => {
	for (const [file, text] of [
		['src/ui/chat-surface.tsx', 'const debug = import.meta.env.VITE_DEBUG;'],
		['src/learning/policy.ts', "const model = process.env.SOCRATINK_TUTOR_MODEL ?? 'x';"],
		['src/inference/operator.ts', 'const key = process.env.JON_LOCAL_API_KEY;'],
	]) {
		const problems = findProblems([{ file, text }]);
		assert.equal(problems.length, 1, file);
		assert.match(problems[0], /\[env-behind-config\].*src\/config\//, file);
	}
});

test('env-behind-config passes config, the server boundary, tests and code outside src', () => {
	const text = 'const port = process.env.PORT;';
	assert.deepEqual(findProblems(['src/config/database.ts', 'src/server/oauth.ts', 'src/app.ts', 'src/server.ts',
		'src/inference/operator.test.ts', 'api/runtime-monitor.ts', 'evals/tutor/live.ts'].map((file) => ({ file, text }))), []);
	assert.deepEqual(findProblems([{ file: 'src/ui/x.ts', text: 'const environment = processEnvironment();' }]), []);
});

test('knip-ignore-has-reason fails on an ignore with no reason and passes the explained ones', () => {
	const problems = findProblems([{ file: 'knip.json', text: JSON.stringify({ entry: ['src/x.ts'], ignore: ['.claude/skills/impeccable/**', 'src/dead.ts'] }) }]);
	assert.equal(problems.length, 1);
	assert.match(problems[0], /\[knip-ignore-has-reason\].*knipIgnoreReasons/);
	assert.deepEqual(findProblems([{ file: 'knip.json', text: JSON.stringify({ ignore: ['.claude/skills/impeccable/**'], ignoreBinaries: ['java'] }) }]), []);
});

test('button-focus-cue names a button selector with no :focus-visible cue, and passes once one names it', () => {
	const buttons = '/* Shape */\n.maps-primary,\n#settings-close {\n\tdisplay: inline-flex;\n}';
	const styles = (list) => ({ file: 'src/ui/styles.css', text: `:focus-visible { outline: none; }\n:is(${list}):focus-visible { text-decoration: underline; }` });
	const missing = findProblems([{ file: 'src/ui/buttons.css', text: buttons }, styles('.maps-primary-wide')]);
	assert.equal(missing.length, 1);
	assert.match(missing[0], /\[button-focus-cue\] styles \.maps-primary, #settings-close as a button/);
	assert.deepEqual(findProblems([{ file: 'src/ui/buttons.css', text: buttons }, styles('.maps-primary, #settings-close')]), []);
});

test('help decisions reject raw reads, including new reads in writers and the audit', () => {
	for (const file of ['src/ui/status.tsx', 'api/foo.ts', 'src/learning/skill-map.ts', 'src/server/skill-map-judge.ts',
		'src/learning/skill-map-grader.ts', 'src/learning/taught-then-right.ts']) {
		for (const text of ['returnValue(check.aided)', 'const value = check?.seenHelp;', "check['aided']", 'const { seenHelp: value } = check;']) {
			const problems = findProblems([{ file, text }]);
			assert.equal(problems.length, 1, `${file}: ${text}`);
			assert.match(problems[0], /helpOf/);
		}
	}
});

test('help decisions allow the owner, writing fields, comments and the raw audit only', () => {
	const audit = 'const seen = check.seenHelp ?? check.aided;';
	const file = 'src/learning/taught-then-right.ts';
	assert.deepEqual(findProblems([
		{ file: 'src/learning/help.ts', text: 'check.aided || check.seenHelp' },
		{ file: 'src/learning/other.ts', text: 'const check = { aided: false }; // check.seenHelp' },
		{ file, text: audit },
	]), []);
	assert.equal(findProblems([{ file, text: `${audit} const bypass = check.aided;` }]).length, 1);
});

test('output-committed fails on files a build, a test or an eval wrote, and passes source with a similar name', () => {
	const problems = findProblems(['.cache/tutor-eval/run.json', 'dist/client/index.html', '.variate/out.md', 'evals/tutor/coverage/index.html'].map((file) => ({ file, text: '' })));
	assert.equal(problems.length, 4);
	assert.match(problems[0], /\[output-committed\].*\.gitignore/);
	assert.deepEqual(findProblems(['scripts/dist-freshness.mjs', 'evals/loop/logs.ts', 'src/server/durable/storage.test.ts'].map((file) => ({ file, text: '' }))), []);
});
