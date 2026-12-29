import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { againChatName } from '../src/learning/ask-again.ts';
import { expect, homeHeading, openApp, userId } from './home-browser.mjs';

// "Ask me this again" in a real browser, with the server's routes scripted (ask-again.tsx, chat-page.tsx, ask-again.css).
const chat = `${userId}:pipes`;
const asked = 'why do metal pipes burst when water freezes?';
const said = (role, text) => ({ id: role, role, display: 'visible', submissionId: 'one', parts: [{ type: 'text', text, state: 'done' }] });
const history = { v: 1, conversationId: chat, messages: [said('user', asked), said('assistant', 'What do you think happens?')], settlements: [{ submissionId: 'one', outcome: 'completed' }] };
const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

/** The app open on a chat that holds the learner's question. `waiting`: what the server says they kept. */
async function onChat(t, waiting = []) {
	const kept = {};
	const writes = [];
	const server = { fails: false, readFails: false };
	const card = `${userId}:${againChatName('q1')}`;
	const app = await openApp(t, { chats: { [chat]: { history }, [card]: { opening: { opening: { move: 'again', roomTitle: '', question: waiting[0]?.question } } } },
		init: { content: `if (location.protocol === 'http:' && !localStorage.getItem(${JSON.stringify(appConfig.chatConversationStorageKey)})) localStorage.setItem(${JSON.stringify(appConfig.chatConversationStorageKey)}, ${JSON.stringify(chat)});` } });
	await app.context.route((url) => url.pathname === appConfig.mapsPath, (route) => route.fulfill({ json: { maps: [], waiting } }));
	await app.context.route(/\/again$/, async (route) => {
		const request = route.request();
		if (request.method() === 'GET' && server.readFails) return route.fulfill({ status: 500, json: {} });
		if (request.method() === 'GET') return route.fulfill({ json: { kept } });
		if (server.fails) return route.fulfill({ status: 500, json: {} });
		const body = request.postDataJSON();
		writes.push([request.method(), body]);
		if (request.method() === 'DELETE') { delete kept[body.submissionId]; return route.fulfill({ json: { kept: null } }); }
		kept[body.submissionId] = { question: body.question, at: new Date().toISOString() };
		return route.fulfill({ json: { kept: kept[body.submissionId] } });
	});
	await app.page.reload();
	return { ...app, writes, server, card };
}

test('the learner keeps their own question in their own words, and can take it back', async (t) => {
	const { page, writes, server } = await onChat(t);
	const offer = page.getByRole('button', { name: 'Ask me this again' });
	const slip = page.getByLabel('On your first screen in three days');
	await offer.click();
	await expect(slip).toBeFocused();
	await expect(slip).toHaveValue(asked);
	await slip.press('Escape');
	await expect(offer).toBeFocused();
	assert.deepEqual(writes, [], 'nothing is kept before Save');
	await offer.click();
	await slip.fill('Why do pipes burst in a frost?');
	server.fails = true;
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('That was not saved');
	await expect(slip).toHaveValue('Why do pipes burst in a frost?');
	server.fails = false;
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('On your first screen in three days')).toBeVisible();
	await page.getByRole('button', { name: /^Undo/ }).click();
	await expect(offer).toBeFocused();
	assert.deepEqual(writes, [['PUT', { submissionId: 'one', question: 'Why do pipes burst in a frost?' }], ['DELETE', { submissionId: 'one' }]]);
});

test('a kept question is one line on the first screen after three days, and opens on a card with nothing cut off', async (t) => {
	const { page, posts, card } = await onChat(t, [{ id: 'q1', question: asked, at: daysAgo(4) }]);
	await expect(homeHeading(page)).toBeVisible();
	await page.getByRole('button', { name: `From memory: ${asked}` }).click();
	const question = page.getByRole('heading', { name: asked });
	await expect(question).toBeVisible();
	const dontKnow = page.getByRole('button', { name: 'I don’t know yet' });
	await expect(dontKnow).toBeVisible();
	const place = await page.evaluate(() => {
		const box = (selector) => { const { top, left } = document.querySelector(selector).getBoundingClientRect(); return { top, left }; };
		const head = getComputedStyle(document.documentElement).getPropertyValue('--header-row-height');
		return { question: box('.again-question'), answer: box('#message'), card: box('.conversation-layout'), header: parseFloat(head) * 16 };
	});
	assert.ok(place.card.top >= place.header, `the card starts under the header: ${JSON.stringify(place)}`);
	assert.equal(place.question.left, place.answer.left, 'question and answer share a left edge');
	await page.locator('#message').fill('Ice takes more room than water.');
	await expect(dontKnow).toBeHidden();
	await page.getByRole('button', { name: 'Hand in' }).click();
	await expect.poll(() => posts.map(({ id, body }) => [id, body.body])).toEqual([[card, 'Ice takes more room than water.']]);
});

test('before three days the app opens on the chat, as before', async (t) => {
	const { page } = await onChat(t, [{ id: 'q1', question: asked, at: daysAgo(1) }]);
	await expect(page.getByText(asked)).toBeVisible();
	await expect(page.getByRole('button', { name: /^From memory/ })).toHaveCount(0);
});

test('when what was kept can\'t be read, nothing is offered, so a second Save can\'t start the wait over', async (t) => {
	const { page, server } = await onChat(t);
	const offer = page.getByRole('button', { name: 'Ask me this again' });
	await expect(offer).toBeVisible();
	server.readFails = true;
	const read = page.waitForResponse(/\/again$/);
	await page.reload();
	await read;
	await expect(page.getByText(asked)).toBeVisible();
	await expect(offer).toHaveCount(0);
});
