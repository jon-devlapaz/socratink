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
const dayFrom = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE');
const waits = (days) => ({ id: 'q1', conversationId: chat, submissionId: 'one', question: asked, at: new Date().toISOString(), back: dayFrom(days) });

/** The app open on a chat that holds the learner's question. `waiting`: what the server says they kept. */
async function onChat(t, waiting = [], { maps = [], turns = history, cardHistory } = {}) {
	const kept = {};
	const writes = [];
	const server = { fails: false, readFails: false, kept };
	let made = 0;
	const card = `${userId}:${againChatName('q1')}`;
	const app = await openApp(t, { chats: { [chat]: { history: turns }, [card]: { ...(cardHistory && { history: { ...cardHistory, conversationId: card } }), opening: { opening: { move: 'again', roomTitle: '', question: waiting[0]?.question } } } },
		init: { content: `if (location.protocol === 'http:' && !localStorage.getItem(${JSON.stringify(appConfig.chatConversationStorageKey)})) localStorage.setItem(${JSON.stringify(appConfig.chatConversationStorageKey)}, ${JSON.stringify(chat)});` } });
	await app.context.route((url) => url.pathname === appConfig.mapsPath, (route) => route.fulfill({ json: { maps, waiting } }));
	await app.context.route(/\/again$/, async (route) => {
		const request = route.request();
		if (request.method() === 'GET' && (server.readFails || (server.cutOff && writes.length))) return route.fulfill({ status: 500, json: {} });
		if (request.method() === 'GET') return route.fulfill({ json: { kept } });
		await server.holds;
		const body = request.postDataJSON();
		writes.push([request.method(), body]);
		if (request.method() === 'DELETE') {
			// As the server does: a page that shows an older one takes nothing back.
			if (kept[body.submissionId]?.id === body.id) delete kept[body.submissionId];
			return server.storesThenFails ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: { kept: kept[body.submissionId] ?? null } });
		}
		// `storesThenFails`: the row was written and the answer to it was lost.
		if (!server.fails) kept[body.submissionId] ??= { id: `row-${made += 1}`, question: body.question, back: body.back };
		if (server.fails || server.storesThenFails) return route.fulfill({ status: 500, json: {} });
		return route.fulfill({ json: { kept: kept[body.submissionId] } });
	});
	await app.page.reload();
	return { ...app, writes, server, card };
}
const parts = (page) => ({ offer: page.getByRole('button', { name: 'Ask me this again' }), slip: page.getByLabel('On your first screen in three days'),
	save: page.getByRole('button', { name: 'Save', exact: true }), cancel: page.getByRole('button', { name: 'Cancel', exact: true }), undo: page.getByRole('button', { name: /^Undo/ }) });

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
	await expect(page.getByRole('alert')).toContainText('Couldn’t tell if that went through');
	await expect(slip).toHaveValue('Why do pipes burst in a frost?');
	server.fails = false;
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('On your first screen in three days')).toBeVisible();
	await page.getByRole('button', { name: /^Undo/ }).click();
	await expect(offer).toBeFocused();
	const save = ['PUT', { submissionId: 'one', question: 'Why do pipes burst in a frost?', back: dayFrom(3) }];
	assert.deepEqual(writes, [save, save, ['DELETE', { submissionId: 'one', id: 'row-1' }]]);
});

test('a kept question is one line on the first screen after three days, and opens on a card with nothing cut off', async (t) => {
	const { page, posts, card } = await onChat(t, [waits(-1)]);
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
	const { page } = await onChat(t, [waits(1)]);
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

test('Cancel and Escape wait for a Save that is on its way, so the slip never says no to a question that is kept', async (t) => {
	const { page, server } = await onChat(t);
	const { offer, slip, save, cancel, undo } = parts(page);
	let answer;
	server.holds = new Promise((done) => { answer = done; });
	await offer.click();
	await save.click();
	await expect(cancel).toBeDisabled();
	await slip.press('Escape');
	await expect(slip).toBeVisible();
	answer();
	await expect(undo).toBeVisible();
	await expect(offer).toHaveCount(0);
});

test('a Save or an Undo whose answer was lost shows what is kept', async (t) => {
	const { page, server } = await onChat(t);
	const { offer, save, undo } = parts(page);
	server.storesThenFails = true;
	await offer.click();
	await save.click();
	await expect(undo).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
	await undo.click();
	await expect(offer).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('with no connection after Save the slip says it can\'t tell, and Cancel looks again', async (t) => {
	const { page, server } = await onChat(t);
	const { offer, slip, save, cancel, undo } = parts(page);
	server.storesThenFails = true;
	server.cutOff = true;
	await offer.click();
	await slip.fill('Why do pipes burst in a frost?');
	await save.click();
	await expect(page.getByRole('alert')).toContainText('Couldn’t tell if that went through');
	await expect(slip).toHaveValue('Why do pipes burst in a frost?');
	server.cutOff = false;
	await cancel.click();
	await expect(undo).toBeVisible();
	await expect(offer).toHaveCount(0);
});

test('when another tab kept the question first, the words written here stay until the learner chooses', async (t) => {
	const { page, server } = await onChat(t);
	const { offer, slip, save, undo } = parts(page);
	await offer.click();
	await slip.fill('My other words?');
	server.kept.one = { id: 'row-9', question: 'The first words?', back: dayFrom(3) };
	await save.click();
	const told = page.getByText('Another tab kept this: “The first words?”');
	await expect(told).toBeVisible();
	await page.reload();
	await expect(told).toBeVisible();
	await undo.click();
	await expect(slip).toHaveValue('My other words?');
	await save.click();
	await expect(told).toHaveCount(0);
	assert.equal(server.kept.one.question, 'My other words?');
});

test('the learner can leave the question another tab kept, and their own words go', async (t) => {
	const { page, server } = await onChat(t);
	const { offer, slip, save, undo } = parts(page);
	await offer.click();
	await slip.fill('My other words?');
	server.kept.one = { id: 'row-9', question: 'The first words?', back: dayFrom(3) };
	await save.click();
	await page.getByRole('button', { name: 'Keep that one' }).click();
	await expect(undo).toBeFocused();
	await expect(page.getByRole('button', { name: 'Keep that one' })).toHaveCount(0);
	await undo.click();
	await expect(offer).toBeVisible();
	assert.deepEqual(server.kept, {});
});

test('Undo on a question that another tab has since replaced takes nothing back, and names the one kept now', async (t) => {
	const { page, server } = await onChat(t);
	const { offer, save, undo } = parts(page);
	await offer.click();
	await save.click();
	server.kept.one = { id: 'row-9', question: 'The newer words?', back: dayFrom(3) };
	await undo.click();
	await expect(page.getByText('Another tab kept this: “The newer words?”')).toBeVisible();
	assert.equal(server.kept.one.id, 'row-9');
	await undo.click();
	await expect(offer).toBeVisible();
	assert.deepEqual(server.kept, {});
});

test('a reload with a slip open stays on its chat when another question is back', async (t) => {
	const { page } = await onChat(t, [waits(1)]);
	const { offer, slip } = parts(page);
	await offer.click();
	await slip.fill('Why do pipes burst in a frost?');
	await page.route((url) => url.pathname === appConfig.mapsPath, (route) => route.fulfill({ json: { maps: [], waiting: [waits(-1)] } }));
	await page.reload();
	await expect(slip).toHaveValue('Why do pipes burst in a frost?');
});

test('words on an open slip are there after leaving the chat, and Cancel lets them go', async (t) => {
	const { page } = await onChat(t);
	const { offer, slip, cancel } = parts(page);
	await offer.click();
	await slip.fill('Why do pipes burst in a frost?');
	await page.reload();
	await expect(slip).toHaveValue('Why do pipes burst in a frost?');
	await cancel.click();
	await page.reload();
	await expect(offer).toBeVisible();
	await offer.click();
	await expect(slip).toHaveValue(asked);
});

test('in Earlier steps a question can still be kept and taken back', async (t) => {
	const later = [{ ...said('user', 'It bursts.'), id: 'u2', submissionId: 'two' }, { ...said('assistant', 'Close.'), id: 'a2', submissionId: 'two' }];
	const { page, writes } = await onChat(t, [], { turns: { ...history, messages: [...history.messages, ...later], settlements: [...history.settlements, { submissionId: 'two', outcome: 'completed' }] } });
	const { offer, save, undo } = parts(page);
	await page.locator('#trail-toggle').click();
	await offer.click();
	await save.click();
	await undo.click();
	await expect(offer).toBeVisible();
	assert.deepEqual(writes.map(([method, { submissionId }]) => [method, submissionId]), [['PUT', 'one'], ['DELETE', 'one']]);
});

test('a question that is back stands beside the line to the learner\'s map, not in its place', async (t) => {
	const maps = [{ id: `${userId}:curated-recursion`, title: 'Recursion', cleared: 0, rooms: 7, due: [], lastActiveAt: new Date().toISOString(), shape: { rooms: [], doors: [] }, next: { id: 'base-case', title: 'Base case', canDo: 'say when it stops' } }];
	const { page } = await onChat(t, [waits(-1)], { maps });
	await expect(page.getByRole('button', { name: `From memory: ${asked}` })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Continue Base case/ })).toBeVisible();
});

test('a question that is back can be let go from the first screen, and a press that failed says so', async (t) => {
	const { page, writes, server } = await onChat(t, [waits(-1)]);
	server.kept.one = { id: 'q1', question: asked, back: dayFrom(-1) };
	const line = page.getByRole('button', { name: `From memory: ${asked}` });
	const drop = page.getByRole('button', { name: /^Don’t ask me this/ });
	await expect(line).toBeVisible();
	server.storesThenFails = true;
	await drop.click();
	await expect(page.getByRole('alert')).toContainText('Couldn’t tell if that went through');
	await expect(line).toBeVisible();
	server.storesThenFails = false;
	await drop.click();
	const said = page.getByText('You won’t be asked this again.');
	await expect(said).toBeFocused();
	await expect(line).toHaveCount(0);
	await expect(drop).toHaveCount(0);
	const gone = ['DELETE', { submissionId: 'one', id: 'q1' }];
	assert.deepEqual(writes, [gone, gone]);
	assert.deepEqual(server.kept, {});
});

test('a question typed while another is back is not offered', async (t) => {
	const { page } = await onChat(t, [waits(-1)], { cardHistory: { ...history, messages: [said('user', 'why does the valve matter here?'), said('assistant', 'It lets the water move.')] } });
	await page.getByRole('button', { name: `From memory: ${asked}` }).click();
	await expect(page.getByText('It lets the water move.')).toBeVisible();
	await page.waitForTimeout(500);
	await expect(parts(page).offer).toHaveCount(0);
});

test('the question and the answer stay on their card beside the feedback', async (t) => {
	const { page } = await onChat(t, [waits(-1)], { cardHistory: { ...history, messages: [said('user', 'Ice takes more room.'), said('assistant', 'It does. The water behind it is squeezed.')] } });
	await page.getByRole('button', { name: `From memory: ${asked}` }).click();
	const question = page.getByRole('heading', { name: asked });
	const answer = page.locator('.turn.you', { hasText: 'Ice takes more room.' });
	await expect(question).toBeVisible();
	await expect(page.getByText('It does. The water behind it is squeezed.')).toBeVisible();
	const [above, below] = await Promise.all([page.locator('#active-turn > section').boundingBox(), answer.boundingBox()]);
	assert.ok(Math.abs(above.y + above.height - below.y) < 1.5 && Math.abs(above.x - below.x) < 1, `one sheet: ${JSON.stringify([above, below])}`);
});
