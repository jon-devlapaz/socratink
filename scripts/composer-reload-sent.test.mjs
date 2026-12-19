import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// A learner sends, and the page reloads before the browser hears the send was taken (swarm, 2026-12-19: prod,
// reload mid-send). The server has the message, so it comes back in the conversation, but the tab's saved draft
// still held the same words, so the composer showed them again, ready to be sent twice. Failure case: text the
// conversation already shows as sent is back in the composer after the reload.
const userId = 'composer-reload-sent-test';
const sent = 'A base case, like n equal to zero, where it returns without calling itself again.';
const say = (text) => [{ type: 'text', text, state: 'done' }];
const conversation = (id) => ({
	v: 1,
	conversationId: id,
	settlements: [{ submissionId: 's1', outcome: 'completed' }],
	messages: [
		{ role: 'user', display: 'visible', submissionId: 's1', parts: say(sent) },
		{ role: 'assistant', display: 'visible', submissionId: 's1', parts: say('Yes. What does each call wait for before it can finish?') },
	],
});

async function open(t) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
	const seen = { id: undefined };
	const history = { fail: false };
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		seen.id = id;
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		if (history.fail) return route.fulfill({ status: 500, json: { error: 'down' } });
		return route.fulfill({ json: conversation(id) });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	return { page, origin, seen, history };
}

test('after a reload, words the conversation shows as sent are not put back in the composer', async (t) => {
	const { page, origin, seen } = await open(t);
	await page.goto(origin);
	await page.getByText(sent).waitFor();
	// The tab saved the words as they were typed, and the reload came before the send was taken.
	await page.evaluate(([id, text]) => {
		sessionStorage.setItem(`socratink-chat-draft:${id}`, text);
		sessionStorage.setItem(`socratink-chat-sending:${id}`, JSON.stringify({ text, sentBefore: 0 }));
	}, [seen.id, sent]);
	await page.reload();
	await page.getByText(sent).first().waitFor();
	await page.waitForTimeout(300);
	assert.equal(await page.locator('#message').inputValue(), '', 'the sent words are not offered again');
	assert.equal(await page.evaluate((id) => sessionStorage.getItem(`socratink-chat-draft:${id}`), seen.id), null, 'nor kept for the next reload');
});

test('after a reload, a draft that differs from what was sent stays in the composer', async (t) => {
	const { page, origin, seen } = await open(t);
	await page.goto(origin);
	await page.getByText(sent).waitFor();
	await page.evaluate((id) => sessionStorage.setItem(`socratink-chat-draft:${id}`, 'half a thought'), seen.id);
	await page.reload();
	await page.getByText(sent).first().waitFor();
	await page.waitForTimeout(300);
	assert.equal(await page.locator('#message').inputValue(), 'half a thought');
});

test('after a reload, a draft that repeats an earlier message the server took stays in the composer', async (t) => {
	const { page, origin, seen } = await open(t);
	await page.goto(origin);
	await page.getByText(sent).waitFor();
	// The same short answer typed again for the next question, not sent yet. An old in-flight mark from a send that
	// never arrived (Cancel, a lost connection) is still in the tab: it was for the first message, not a second.
	await page.evaluate(([id, text]) => {
		sessionStorage.setItem(`socratink-chat-draft:${id}`, text);
		sessionStorage.setItem(`socratink-chat-sending:${id}`, JSON.stringify({ text, sentBefore: 1 }));
	}, [seen.id, sent]);
	await page.reload();
	await page.getByText(sent).first().waitFor();
	await page.waitForTimeout(300);
	assert.equal(await page.locator('#message').inputValue(), sent);
});

test('a reload whose conversation fails to load keeps the in-flight mark for the next reload', async (t) => {
	const { page, origin, seen, history } = await open(t);
	await page.goto(origin);
	await page.getByText(sent).waitFor();
	await page.evaluate(([id, text]) => {
		sessionStorage.setItem(`socratink-chat-draft:${id}`, text);
		sessionStorage.setItem(`socratink-chat-sending:${id}`, JSON.stringify({ text, sentBefore: 0 }));
	}, [seen.id, sent]);
	history.fail = true;
	await page.reload();
	await page.locator('#message').waitFor();
	await page.waitForTimeout(500);
	history.fail = false;
	await page.reload();
	await page.getByText(sent).first().waitFor();
	await page.waitForTimeout(300);
	assert.equal(await page.locator('#message').inputValue(), '', 'the second reload still knows the words were sent');
});
