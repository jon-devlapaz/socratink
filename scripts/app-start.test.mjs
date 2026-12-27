// The whole app, started as Vercel starts it: through its function file, in a folder that holds no built page, with only
// the settings a cold start has. Each start is its own process, as the app reads its settings when it is imported.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const file = (path) => JSON.stringify(new URL(`../${path}`, import.meta.url).href);
const hosted = { VERCEL: '1', SESSION_SECRET: 'synthetic-session-secret', DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/none' };

/** Starts the app with only `settings`, runs `body` in that process, and returns what `body` returned and what was logged as an error. */
function start(settings, body) {
	const folder = mkdtempSync(join(tmpdir(), 'socratink-start-'));
	try {
		const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '--eval', `
			import { registerHooks } from 'node:module';
			registerHooks({ resolve: (name, from, next) => next(name.endsWith('/dist/app.mjs') ? ${file('src/app.ts')} : name, from) });
			const { default: entry } = await import(${file('api/%5B...path%5D.ts')});
			const { default: app } = await import(${file('src/app.ts')});
			const ask = async (path, init) => {
				const response = await entry.fetch(new Request('https://socratink.test' + path, init));
				return { status: response.status, body: await response.text() };
			};
			const result = await (${body})(ask, app.routes);
			process.stdout.write('\\n' + JSON.stringify(result), () => process.exit());
		`], { cwd: folder, env: { PATH: process.env.PATH, ...settings }, encoding: 'utf8', timeout: 60_000 });
		assert.equal(run.status, 0, run.stderr);
		return { result: JSON.parse(run.stdout.split('\n').at(-1)), errors: run.stderr };
	} finally { rmSync(folder, { recursive: true, force: true }); }
}

test('a cold start on Vercel, before any request brings its sign-in token, starts with no error, and the token turns the tutor on', () => {
	const { result, errors } = start(hosted, `async (ask) => [await ask('/healthz'), await ask('/healthz', { headers: { 'x-vercel-oidc-token': 'synthetic' } })]`);
	assert.deepEqual(result.map(({ status }) => status), [503, 200]);
	assert.equal(errors, '', 'a line on every cold start hides the real errors');
});

test('with no session cookie, every API route but the few open ones refuses, a route added later too', () => {
	// Signing in, and the library list, which is the same for everyone. Feedback is off (404) with no token set.
	const open = /^(?:GET \/api\/session\/logout|POST \/api\/session|GET \/api\/library|POST \/api\/feedback|GET \/api\/auth\/.*)$/;
	const { result } = start({}, `async (ask, routes) => {
		const named = [...new Set(routes.filter(({ method, path }) => method !== 'ALL' && path.startsWith('/api/')).map(({ method, path }) => method + ' ' + path))];
		return Promise.all(named.map(async (name) => {
			const [method, path] = name.split(' ');
			return [name, (await ask(path.replace(/:\\w+/g, 'someone:chat'), { method, ...(method === 'GET' ? {} : { body: '{}' }) })).status];
		}));
	}`);
	assert.ok(result.length > 20, 'the routes were found');
	assert.deepEqual(result.filter(([name, status]) => !open.test(name) && status !== 401 && status !== 403), []);
});

test('the app offers no second tutor unless the operator named one, so a learner\'s words go to no other provider', () => {
	const { result } = start({ SOCRATINK_TUTOR_MODEL: 'tutor-model', JON_LOCAL_API_KEY: 'synthetic' }, `(ask) => ask('/api/session', { method: 'POST' })`);
	assert.equal(result.status, 200);
	assert.equal(JSON.parse(result.body).tutorModels, undefined);
});
