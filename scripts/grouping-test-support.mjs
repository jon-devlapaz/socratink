import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, relative, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { chromium } from 'playwright';
import { appConfig } from '../src/config/app.config.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { mountBrowserBridge } from '../src/server/durable/browser-bridge.ts';

export const payment = {
	prompt: 'Which requests belong to the same purchase? Stack them.', grouping: true, reasoning: true,
	choices: [
		{ value: 'issued-a', label: 'Initial $40 checkout' },
		{ value: 'issued-b', label: 'Identical retry after a missing confirmation' },
		{ value: 'issued-c', label: 'Unrelated second purchase for $40' },
	],
};
export const fractions = { prompt: 'Stack equal fractions.', grouping: true, reasoning: true,
	choices: ['1/2', '2/4', '3/4'].map((label, i) => ({ value: `frac-${i}`, label })) };
export const retryQuestion = 'You stacked the retry. If the first request went through, how many charges should you see?';
export const purchaseQuestion = 'You stacked the second purchase. How many receipts would two separate purchases generate?';
export const fractionQuestion = 'You stacked 1/2 and 2/4. How could you draw both on the same strip?';
export const clue = 'The app did not see a confirmation after the first checkout.';

export async function inDirectory(t) {
	await mkdir('.cache', { recursive: true });
	const dir = await mkdtemp(resolve('.cache/grouping-test-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

export async function openApp(t, app) {
	let port;
	const server = await new Promise(done => {
		const http = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, address => {
			port = address.port;
			done(http);
		});
	});
	t.after(() => close(server));
	return `http://127.0.0.1:${port}`;
}

export function staticApp(dir) {
	dir = relative(process.cwd(), dir);
	const app = new Hono();
	app.get('/', serveStatic({ path: join(dir, 'index.html') }));
	app.get('*', serveStatic({ root: dir }));
	return app;
}

export async function browserAt(t, origin, dir) {
	const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
	const executablePath = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined);
	const browser = await chromium.launch({ executablePath, env: { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir } });
	t.after(() => browser.close());
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
		serviceWorkers: 'block' });
	const unexpected = [];
	await context.route('**/*', route => {
		const url = new URL(route.request().url());
		if (url.origin === origin) return route.continue();
		unexpected.push(url.origin);
		return route.abort();
	});
	t.after(() => assert.deepEqual(unexpected, [], 'browser must never request external endpoints'));
	const page = await context.newPage();
	page.setDefaultTimeout(7_000);
	return { page, context };
}

export function buildUI(script, outDir) {
	const trap = 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = async () => {
		console.error('UNEXPECTED_BUILD_FETCH'); throw new Error('Network disabled in grouping build');
	};`);
	const run = spawnSync('pnpm', [script, '--outDir', outDir], { encoding: 'utf8', timeout: 30_000,
		env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME,
			XDG_DATA_HOME: process.env.XDG_DATA_HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME, TMPDIR: resolve(outDir, '..'), NODE_OPTIONS: `--import=${trap}`,
			VERCEL_ENV: 'preview', VERCEL: '1', AI_GATEWAY_API_KEY: 'synthetic-unused-key' } });
	assert.doesNotMatch(run.stdout + run.stderr, /UNEXPECTED_BUILD_FETCH/);
	assert.equal(run.status, 0, run.error?.message ?? run.stdout + run.stderr);
}

function close(server) {
	server.closeAllConnections?.();
	return new Promise(done => server.close(done));
}

export async function durableFixture(t, dir, judgments) {
	const requests = [];
	const provider = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const messages = JSON.parse(body).messages;
		requests.push(messages);
		const user = messages.findLast(message => message.role === 'user');
		const text = typeof user.content === 'string' ? user.content : user.content.map(part => part.text).join('');
		const afterTool = messages.at(-1)?.role === 'tool';
		const isHint = text.includes('Asked for a hint.');
		let tool, args, reply;
		if (isHint && !afterTool) {
			tool = 'mark_reveal'; args = { kind: 'hint' };
		} else if (isHint) reply = clue;
		else if (judgments && text.startsWith('Submitted judgments:')) reply = judgments.respond(text);
		else if (text.startsWith('Submitted stack:')) {
			reply = text.includes('2/4') ? fractionQuestion : text.includes('Unrelated second purchase') ? purchaseQuestion : retryQuestion;
		} else {
			tool = 'present_question';
			args = typeof judgments?.card === 'function' ? judgments.card(text) : judgments?.card ?? (text.includes('fractions') ? fractions : payment);
		}
		response.writeHead(200, { 'Content-Type': 'text/event-stream' });
		const send = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: 'synthetic',
			model: 'synthetic', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		if (tool) {
			send({ role: 'assistant', tool_calls: [{ index: 0, id: `scripted-${requests.length}`, type: 'function',
				function: { name: tool, arguments: JSON.stringify(args) } }] });
			send({}, 'tool_calls');
		} else { send({ role: 'assistant', content: reply }); send({}, 'stop'); }
		response.end('data: [DONE]\n\n');
	});
	await new Promise(done => provider.listen(0, '127.0.0.1', done));
	t.after(() => close(provider));
	const model = { provider: 'jon-local', modelId: 'synthetic', apiKey: 'synthetic',
		baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, contextWindow: 128000, maxTokens: 4096 };
	const options = { target: { kind: 'sqlite', filename: join(dir, 'history.db') }, resolveModel: async () => model };
	let engine = await openEngine(options);
	t.after(() => engine.close());
	return {
		requests,
		async restart() { await engine.close(); engine = await openEngine(options); },
		async settled(id, submissionId) {
			assert.ok(submissionId);
			for (let i = 0; i < 300; i += 1) {
				const state = await engine.snapshot(id);
				const submission = state.submissions.find(entry => entry.id === submissionId);
				if (submission?.outcome) { assert.equal(submission.outcome, 'completed'); await delay(25); return state; }
				await delay(25);
			}
			assert.fail('The tutor turn did not settle.');
		},
		bridge() {
			const app = new Hono();
			mountBrowserBridge(app, engine, async () => ({ provider: 'jon-local', modelId: model.modelId }));
			return app;
		},
		mount(app) { app.route(appConfig.chatAgentPath, this.bridge()); },
	};
}
