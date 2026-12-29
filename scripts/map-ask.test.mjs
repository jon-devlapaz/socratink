import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { expect, openApp, userId } from './home-browser.mjs';

// Failure case: a learner types "show my map", the tutor answers it, and that reply costs them credit, or teaches with none taken.
const chat = `${userId}:salt`;
const question = 'Why does the cell swell?';
const said = (role, text) => ({ id: role, role, display: 'visible', submissionId: 'one', parts: [{ type: 'text', text, state: 'done' }] });
const history = { v: 1, conversationId: chat, messages: [said('user', 'Teach me osmosis'), said('assistant', question)], settlements: [{ submissionId: 'one', outcome: 'completed' }] };
const map = { ...mapView(curatedById('recursion').map, []), id: `${userId}:curated-recursion`, title: 'Recursion' };

const onChat = (t, more = {}, options = {}) => openApp(t, { ...options, chats: { [chat]: { history, ...more } },
	init: { content: `if (location.protocol === 'http:' && !localStorage.getItem(${JSON.stringify(appConfig.chatConversationStorageKey)})) localStorage.setItem(${JSON.stringify(appConfig.chatConversationStorageKey)}, ${JSON.stringify(chat)});` } });
const send = async (page, text) => { await page.locator('#message').fill(text); await page.getByRole('button', { name: 'Send message' }).click(); };

test('"show my map" is answered by the app, and the tutor and the open question are left alone', async (t) => {
	const { page, posts } = await onChat(t, { map: { map } });
	await expect(page.getByText(question)).toBeVisible();
	for (const ask of ['show my map', 'Can I see my map?', 'open the map please']) {
		await send(page, ask);
		const key = page.getByRole('button', { name: 'Open your map', exact: true });
		await expect(key).toBeInViewport();
		await expect(page.locator('#message')).toHaveValue('');
	}
	await expect(page.getByText(question)).toBeVisible();
	assert.deepEqual(posts, []);
	await page.getByRole('button', { name: 'Open your map', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
});

test('a chat with no map says so, and writing on takes the line away', async (t) => {
	const { page, posts } = await onChat(t);
	await expect(page.getByText(question)).toBeVisible();
	await send(page, 'show my map');
	await expect(page.getByText('This chat has no map.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open your map', exact: true })).toHaveCount(0);
	assert.deepEqual(posts, []);
	await send(page, 'Water goes in.');
	await expect(page.getByText('This chat has no map.')).toHaveCount(0);
	await expect.poll(() => posts.map(({ body }) => body.body)).toEqual(['Water goes in.']);
});

test('the answer is in view on a small screen however long the chat is, and is not said before the map was looked for', async (t) => {
	const long = Array(60).fill('Water crosses the membrane toward the side that holds more salt.').join('\n\n');
	const { page, context } = await onChat(t, { history: { ...history, messages: [said('user', 'Teach me osmosis'), said('assistant', long)] } }, { viewport: { width: 320, height: 480 } });
	await expect(page.getByText('Teach me osmosis')).toBeAttached();
	let answer;
	const read = new Promise((done) => { answer = done; });
	await context.route(/\/map$/, async (route) => { await read; return route.fulfill({ json: { map } }); });
	await send(page, 'show my map');
	await expect(page.getByText('Looking for your map…')).toBeInViewport();
	await page.locator('#message').fill('Water');
	answer();
	await expect(page.getByRole('button', { name: 'Open your map', exact: true })).toBeInViewport();
	await expect(page.locator('#message')).toBeFocused();
});

test('the button opens the map as soon as it shows, with no other read of the map', async (t) => {
	const { page, context } = await onChat(t);
	await expect(page.getByText(question)).toBeVisible();
	await page.waitForLoadState('networkidle');
	let reads = 0;
	// The map is made now. Only the first read finds it: the page's own later ones fail.
	await context.route(/\/map(\?|$)/, (route) => (reads += 1) === 1 ? route.fulfill({ json: { map } }) : route.fulfill({ status: 500, json: {} }));
	await send(page, 'show my map');
	await page.getByRole('button', { name: 'Open your map', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeVisible({ timeout: 1000 });
});

test('Send again on refused words that now ask for the map is answered by the app too', async (t) => {
	const { page, posts } = await onChat(t, { map: { map } });
	await expect(page.getByText(question)).toBeVisible();
	await send(page, 'a'.repeat(16_001));
	const again = page.getByRole('button', { name: 'Send again' });
	await expect(again).toBeVisible();
	const sent = posts.length;
	await page.locator('#message').fill('show my map');
	await again.click();
	await expect(page.getByRole('button', { name: 'Open your map', exact: true })).toBeInViewport();
	assert.equal(posts.length, sent);
});

test('on a first screen, with the library or without, there is no chat to ask about, so the words go to the tutor', async (t) => {
	for (const library of [true, false]) await t.test(`library ${library}`, async (t) => {
		const { page, posts } = await openApp(t, { library });
		await send(page, 'show my map');
		await expect.poll(() => posts.map(({ body }) => body.body)).toEqual(['show my map']);
	});
});

test('words that ask for more than the map, or that can be an answer, go to the tutor', async (t) => {
	for (const text of ['show my map and explain osmosis', 'map', 'The map']) await t.test(text, async (t) => {
		const { page, posts } = await onChat(t, { map: { map } });
		await expect(page.getByText(question)).toBeVisible();
		await send(page, text);
		await expect.poll(() => posts.map(({ body }) => body.body)).toEqual([text]);
	});
});
