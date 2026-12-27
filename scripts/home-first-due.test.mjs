import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { roomDoneLine } from '../src/learning/learner-text.ts';
import { expect, openApp, userId } from './home-browser.mjs';

// Browser walk, 2026-12-26: the app reopened on yesterday's chat while a check was due. The learner typed a question there,
// and its reply made that day's check count as with help. Home, where the check leads, comes first. Real browser, scripted routes.
const chat = `${userId}:yesterday`;
const mapId = `${userId}:map`;
const asked = 'Why does a list shrink each time?';
const row = (due) => ({ id: mapId, title: 'Recursion', cleared: 0, rooms: 1, lastActiveAt: '2026-12-13T09:00:00.000Z',
	due: due ? [{ id: 'a', title: 'Base case', at: '2026-12-10T09:00:00.000Z', question: 'When does it stop?' }] : [],
	shape: { rooms: [{ id: 'a', state: 'open', goal: true, due }], doors: [] } });
const said = (role, text, submissionId = 'one') => ({ id: `${role}-${submissionId}`, role, display: 'visible', submissionId, parts: [{ type: 'text', text, state: 'done' }] });
const history = (reply = 'What is left after one step?', settled = true) => ({ v: 1, conversationId: chat,
	messages: [said('user', asked), ...(reply ? [said('assistant', reply)] : [])], settlements: settled ? [{ submissionId: 'one', outcome: 'completed' }] : [] });
const checkOpening = { opening: { move: 'due', roomTitle: 'Base case', question: 'When does it stop?', mode: 'due' } };
const checkMap = (lastAnswer) => ({ map: { id: mapId, goal: 'Recursion', targetLevel: 4, clearedCount: 0, doors: [], otherBranches: [],
	rooms: [{ id: 'a', goal: true, state: 'open', here: true, visited: true, helped: false, title: 'Base case', canDo: 'Say when it stops', marks: ['own'] }] },
	...(lastAnswer && { lastAnswer: { roomId: 'a', submissionId: 'one' } }) });

/** The app open on yesterday's chat with nothing due. `maps` and `held` can change before the next load. */
async function onYesterday(t, held = { history: history() }) {
	const maps = [row(false)];
	const chats = { [chat]: held };
	const key = JSON.stringify(appConfig.chatConversationStorageKey);
	const app = await openApp(t, { maps, chats, init: { content: `if (location.protocol === 'http:' && !localStorage.getItem(${key})) localStorage.setItem(${key}, ${JSON.stringify(chat)});` } });
	await expect(app.page.getByText(asked)).toBeVisible();
	return { ...app, held, due: () => { maps[0] = row(true); } };
}
const card = (page) => page.locator('.home-desk-card');
const isHome = async (page) => {
	await expect(card(page)).toContainText('Base case');
	await expect(page.getByRole('button', { name: 'Start the check' })).toBeVisible();
	await expect(page.getByText(asked)).toHaveCount(0);
};
const isChat = async (page) => {
	await expect(page.getByText(asked)).toBeVisible();
	await expect(card(page)).toBeHidden();
};

test('a fresh load with a check due shows Home, a reload or a new tab, and sends nothing', async (t) => {
	const { page, context, origin, posts, due } = await onYesterday(t);
	due();
	await page.reload();
	await isHome(page);
	const tab = await context.newPage();
	await tab.goto(origin);
	await isHome(tab);
	assert.deepEqual(posts, []);
});

test('the chat the learner then chooses opens, though the check is still due', async (t) => {
	const { page, origin, due } = await onYesterday(t);
	due();
	await page.reload();
	await isHome(page);
	// Any way into a chat (History, the map, Home) selects it and reloads (switchChatConversation); another open tab follows.
	const other = await page.context().newPage();
	await other.goto(origin);
	await isHome(other);
	await other.evaluate(([key, id]) => { localStorage.setItem(key, id); }, [appConfig.chatConversationResetKey, chat]);
	await isChat(page);
});

test('with nothing due the chat comes back, as before', async (t) => {
	const { page } = await onYesterday(t);
	await page.reload();
	await isChat(page);
});

test('a map list that does not answer holds the chat back two seconds, no more', async (t) => {
	const { page } = await onYesterday(t);
	await page.route('**/api/maps*', () => {});
	const began = Date.now();
	await page.reload();
	await isChat(page);
	assert.ok(Date.now() - began < 5_000);
});

test('words not sent keep the chat', async (t) => {
	const { page, due } = await onYesterday(t);
	const words = 'Half an answer';
	await page.locator('#message').fill(words);
	due();
	await page.reload();
	await isChat(page);
	await expect(page.locator('#message')).toHaveValue(words);
});

test('a reply still running keeps the chat', async (t) => {
	const { page, held, due } = await onYesterday(t);
	held.history = history(undefined, false);
	due();
	await page.reload();
	await isChat(page);
});

test('an address with something in it, and a link from another page, keep the chat', async (t) => {
	const { page, origin, due } = await onYesterday(t);
	due();
	for (const path of [`/#map=${encodeURIComponent(mapId)}&room=a`, '/?from=mail']) {
		await page.goto('about:blank');
		await page.goto(`${origin}${path}`);
		await isChat(page);
	}
	await page.goto('about:blank');
	await page.goto(origin, { referer: 'https://mail.example/' });
	await isChat(page);
});

test('the due check itself comes back while it waits for its answer; once it is over, Home does', async (t) => {
	const { page, held, due } = await onYesterday(t);
	due();
	Object.assign(held, { opening: checkOpening, map: checkMap() });
	await page.reload();
	await isChat(page);
	held.map = checkMap(true);
	await page.reload();
	await isHome(page);
});

test('a check whose sitting ended is over, graded or not', async (t) => {
	const { page, held, due } = await onYesterday(t);
	due();
	Object.assign(held, { opening: checkOpening, map: checkMap(), history: history(`Yes.\n\n${roomDoneLine}`) });
	await page.reload();
	await isHome(page);
});

// Phone dogfood, 2026-12-17: with a map in use, the deck's key sat under the cards, below the fold (y=850 of 844).
test('on a phone with a check due, the key to the next card is on the first screen', async (t) => {
	const { page } = await openApp(t, { maps: [row(true)] });
	await expect(card(page)).toContainText('Base case');
	await expect(page.getByRole('heading', { name: 'Start something new' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Next card' })).toBeInViewport({ ratio: 1 });
});
