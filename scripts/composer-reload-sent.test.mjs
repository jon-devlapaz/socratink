import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import * as home from './home-browser.mjs';
import { listenOnFreePort } from './vite-test-server.mjs';

// A learner sends, and the page reloads before the browser hears the send was taken (swarm, 2026-12-19: prod,
// reload mid-send). The server has the message, so it comes back in the conversation, but the tab's saved draft
// still held the same words, so the composer showed them again, ready to be sent twice. Failure case: text the
// conversation already shows as sent is back in the composer after the reload.
const userId = 'composer-reload-sent-test';
const sent = 'A base case, like n equal to zero, where it returns without calling itself again.';
const say = (text) => [{ type: 'text', text, state: 'done' }];
const card = [{ type: 'data-questionnaire', data: { kind: 'question', submitLabel: 'Continue', items: [{
	name: 'waits', prompt: 'What does each call wait for?', required: true, multiple: false,
	choices: [{ value: 'smaller', label: 'The smaller call' }, { value: 'nothing', label: 'Nothing' }], input: { label: 'Your reason' },
}] } }];
const conversation = (id, { reply = say('Yes. What does each call wait for before it can finish?'), later = [] } = {}) => ({
	v: 1,
	conversationId: id,
	settlements: [{ submissionId: 's1', outcome: 'completed' }, ...later.map((_, index) => ({ submissionId: `later${index}`, outcome: 'completed' }))],
	messages: [
		{ role: 'user', display: 'visible', submissionId: 's1', parts: say(sent) },
		{ role: 'assistant', display: 'visible', submissionId: 's1', parts: reply },
		...later.flatMap((text, index) => ['user', 'assistant'].map((role) => ({ role, display: 'visible', submissionId: `later${index}`,
			parts: say(role === 'user' ? text : 'Go on.') }))),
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
	const seen = { id: undefined, userId };
	const history = { fail: false };
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId: seen.userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		seen.id = id;
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		if (history.fail) return route.fulfill({ status: 500, json: { error: 'down' } });
		return route.fulfill({ json: conversation(id, history) });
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

// Swarm S069, 2026-12-26 (prod, 2 of 2): a guest typed 20 words in a room and opened the same address again in the same
// tab, or went to a page that does not exist and came back. The composer was empty and nothing said so. Only a reload
// brought a draft back, because a copy of a tab holds the first tab's drafts and must not show them.
const words = 'Each call waits for the smaller one, so the first call finishes last.';
const composer = (page) => page.locator('#message');
const ready = (page) => page.getByText(sent).first().waitFor();

test('the same tab coming back to the conversation finds its unsent words; a copy of the tab does not', async (t) => {
	const { page, origin } = await open(t);
	await page.goto(origin);
	await ready(page);
	await composer(page).fill(words);
	await page.goto(origin);
	await ready(page);
	await expect(composer(page)).toHaveValue(words);
	await page.goto(`${origin}/404.html`);
	await page.goBack();
	await ready(page);
	await expect(composer(page)).toHaveValue(words);
	await page.goto(`${origin}/404.html`);
	await page.getByRole('link', { name: 'Home', exact: true }).click();
	await ready(page);
	await expect(composer(page)).toHaveValue(words);

	// The tab came back, so its own mark is gone: a copy made now finds none, and stays empty when it comes back itself.
	const [copy] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open(location.href); })]);
	await ready(copy);
	await expect(composer(copy)).toHaveValue('');
	await copy.goto(origin);
	await ready(copy);
	await expect(composer(copy)).toHaveValue('');
	await composer(copy).fill('Other words in the copy');
	await copy.goto(origin);
	await ready(copy);
	await expect(composer(copy)).toHaveValue('Other words in the copy');
	await page.goto(origin);
	await ready(page);
	await expect(composer(page)).toHaveValue(words);
});

test('the same tab coming back finds its unsent question card work', async (t) => {
	const { page, origin, history } = await open(t);
	history.reply = card;
	await page.goto(origin);
	const reason = page.locator('#active-turn .questionnaire').getByLabel('Your reason', { exact: true });
	await page.getByRole('radio', { name: 'The smaller call' }).click();
	await reason.fill(words);
	await page.goto(origin);
	await expect(reason).toHaveValue(words);
	await expect(page.getByRole('radio', { name: 'The smaller call' })).toBeChecked();
});

test('the same tab coming back finds the words in its tray', async (t) => {
	const { page, origin } = await home.openApp(t);
	const tray = page.locator('.tray-tab');
	await page.locator('.tray-open').waitFor({ state: 'attached' });
	await page.evaluate((kept) => sessionStorage.setItem('socratink-tray', kept), JSON.stringify({ owner: home.userId, id: 'one', words, draft: '' }));
	await page.goto(`${origin}/404.html`);
	await page.goto(origin);
	await home.expect(tray).toHaveAttribute('aria-label', 'Open Your words');
});

test('a tab that left while its answer was on its way does not offer the sent answer again', async (t) => {
	for (const later of [[], ['A second answer, sent from another tab.']]) {
		const { page, origin, seen, history } = await open(t);
		await page.goto(origin);
		await ready(page);
		await page.evaluate(([id, text]) => {
			sessionStorage.setItem(`socratink-chat-draft:${id}`, text);
			sessionStorage.setItem(`socratink-chat-sending:${id}`, JSON.stringify({ text, sentBefore: 0 }));
		}, [seen.id, sent]);
		history.later = later;
		await page.goto(`${origin}/404.html`);
		await page.goto(origin);
		// Earlier turns are folded away, so the newest message is the one on screen.
		await page.getByText(later.at(-1) ?? sent).first().waitFor();
		await page.waitForTimeout(300);
		assert.equal(await composer(page).inputValue(), '', `${later.length} later messages`);
		assert.equal(await page.evaluate((id) => sessionStorage.getItem(`socratink-chat-draft:${id}`), seen.id), null);
	}
});

test('a new topic deletes the unsent words for good, and someone else who signs in never sees them', async (t) => {
	const { page, origin, seen } = await open(t);
	await page.goto(origin);
	await ready(page);
	const first = seen.id;
	await composer(page).fill(words);
	seen.userId = 'someone-else';
	await page.goto(`${origin}/404.html`);
	await page.goto(origin);
	await ready(page);
	await expect(composer(page)).toHaveValue('');
	assert.ok(seen.id.startsWith('someone-else:'));

	// The first learner is back in their own conversation, and gives the words up.
	seen.userId = userId;
	const openFirst = async () => {
		await page.evaluate(([key, id]) => localStorage.setItem(key, id), [appConfig.chatConversationStorageKey, first]);
		await page.goto(origin);
		await ready(page);
	};
	await openFirst();
	await expect(composer(page)).toHaveValue(words);
	await page.locator('#menu-trigger').click();
	await page.getByRole('button', { name: 'New topic' }).click();
	await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Start new topic' }).click()]);
	await ready(page);
	await expect(composer(page)).toHaveValue('');
	await openFirst();
	assert.equal(seen.id, first);
	await expect(composer(page)).toHaveValue('');
});

// Playwright turns the browser's back/forward cache off, so its two events are sent by hand here.
test('a page shown again from the back/forward cache leaves no mark, and starts again if its words were sent since', async (t) => {
	const { page, origin, seen } = await open(t);
	await page.goto(origin);
	await ready(page);
	await composer(page).fill(words);
	const fire = (type) => page.evaluate((name) => { window.dispatchEvent(new PageTransitionEvent(name, { persisted: true })); }, type);
	const marked = () => page.evaluate(() => sessionStorage.getItem('socratink-tab-left'));
	await page.evaluate(() => { window.samePage = true; });
	await fire('pagehide');
	assert.equal(await marked(), '1');
	await fire('pageshow');
	assert.equal(await marked(), null);
	await page.waitForTimeout(300);
	assert.equal(await page.evaluate(() => window.samePage), true, 'nothing changed, so the page stays');
	await expect(composer(page)).toHaveValue(words);

	await fire('pagehide');
	await page.evaluate((id) => sessionStorage.removeItem(`socratink-chat-draft:${id}`), seen.id);
	await Promise.all([page.waitForEvent('load'), fire('pageshow')]);
	await ready(page);
	await expect(composer(page)).toHaveValue('');
});
