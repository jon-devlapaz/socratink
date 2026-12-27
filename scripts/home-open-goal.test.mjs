import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { expect, openApp, userId } from './home-browser.mjs';

// Failure case: a learner left a goal from their page before its written question, went Home, and found no sign of the
// lesson: a guest saw the first-time screen. Real browser, scripted routes; Home's words are held in home-next.test.mjs.
const open = { id: `${userId}:goal`, goal: 'Explain why water moves toward the side with more dissolved in it', at: '2026-12-12T09:00:00.000Z' };
const due = { id: `${userId}:map`, title: 'Recursion', cleared: 0, rooms: 1, lastActiveAt: '2026-12-13T09:00:00.000Z',
	due: [{ id: 'base-case', title: 'Base case', canDo: 'Say when it stops', at: '2026-12-10T09:00:00.000Z' }], shape: { rooms: [{ id: 'base-case', state: 'open', goal: true, due: true }], doors: [] } };
const next = (page) => page.getByRole('region', { name: 'Your next step' });
const goalLine = (page) => next(page).getByRole('button', { name: `Continue: ${open.goal}` });
const begin = (page) => page.getByRole('heading', { name: 'What would you like to understand?' });

test('one tap on Home goes back to the chat of a goal left unfinished, and sends nothing', async (t) => {
	const { page, posts } = await openApp(t, { guest: true, open });
	await expect(page.getByRole('heading', { level: 1, name: 'What would you like to understand?' })).toBeVisible();
	const [request] = await Promise.all([page.waitForRequest((each) => each.url().includes(encodeURIComponent(open.id))),
		goalLine(page).click()]);
	assert.equal(request.method(), 'GET');
	await expect(page.getByText('What do you think happens?')).toBeVisible();
	await expect(page.getByText(open.goal)).toBeVisible();
	assert.deepEqual(posts, []);
});

test('the line under a check that is due goes back to the same chat', async (t) => {
	const { page, posts } = await openApp(t, { open, maps: [due] });
	await expect(next(page)).toContainText('Ready to check: Base case');
	await goalLine(page).click();
	await expect(page.getByText('What do you think happens?')).toBeVisible();
	assert.deepEqual(posts, []);
});

// Failure case: the tap opened the goal's chat and left the words in Home's composer under a blank Home nothing leads back to.
for (const [where, maps] of [['alone', []], ['under a due check', [due]]]) {
	test(`words typed on Home wait for the next Home when the goal's line ${where} is tapped`, async (t) => {
		const { page, posts } = await openApp(t, { open, maps });
		const words = 'A long question I was half way through';
		await page.locator('#message').fill(words);
		await goalLine(page).click();
		await expect(page.getByText('What do you think happens?')).toBeVisible();
		await expect(page.locator('#message')).toHaveValue('');
		await page.getByRole('button', { name: 'Home', exact: true }).click();
		await expect(next(page)).toBeVisible();
		await expect(page.locator('#message')).toHaveValue(words);
		assert.deepEqual(posts, []);
	});
}

/** Holds the check's room link until the test lets it go; `letGo(true)` fails it. Home stays mounted meanwhile. */
async function holdLink(page) {
	const held = [];
	await page.route('**/map/link', async (route) => {
		const fail = await new Promise((resolve) => { held.push(resolve); });
		return fail ? route.abort() : route.fallback();
	});
	await next(page).getByRole('button', { name: /^Ready to check/ }).click();
	await expect.poll(() => held.length).toBe(1);
	return async (fail) => {
		const ended = page.waitForEvent(fail ? 'requestfailed' : 'requestfinished', (request) => request.url().endsWith('/map/link'));
		held[0](fail);
		await ended;
		await page.waitForTimeout(300);
	};
}

// Failure case (Astra, PR 724): the learner pressed the check on a slow line, then sent a question from Home. The late room
// took them out of the chat they had just begun.
for (const fails of [false, true]) {
	test(`words sent from Home while a check is still opening keep the learner in their chat when the room ${fails ? 'fails' : 'answers'} late`, async (t) => {
		const { page, posts } = await openApp(t, { maps: [due] });
		const letGo = await holdLink(page);
		await page.locator('#message').fill('Why do tides happen?');
		await page.getByRole('button', { name: 'Send message', exact: true }).click();
		await expect(begin(page)).toBeHidden();
		const chat = () => page.evaluate((key) => localStorage.getItem(key), appConfig.chatConversationStorageKey);
		const before = await chat();
		await letGo(fails);
		assert.equal(await chat(), before);
		await expect(page.getByText('Why do tides happen?')).toBeVisible();
		await expect(page.getByRole('region', { name: /^Room: / })).toHaveCount(0);
		assert.deepEqual(posts.filter((post) => post.body.body).map((post) => post.body.body), ['Why do tides happen?']);
	});
}

// Failure case (Astra, PR 724): words typed on Home were gone after a trip to a room from its line.
test('words typed on Home wait for the next Home when a room is opened from its line', async (t) => {
	const { page } = await openApp(t, { maps: [due] });
	const words = 'A long question I was half way through';
	await page.locator('#message').fill(words);
	await next(page).getByRole('button', { name: /^Ready to check/ }).click();
	await expect(page.getByRole('region', { name: /^Room: / })).toBeVisible();
	await expect(page.locator('#message')).not.toHaveValue(words);
	await page.getByRole('button', { name: 'Home', exact: true }).click();
	await expect(next(page)).toBeVisible();
	await expect(page.locator('#message')).toHaveValue(words);
});

// Failure case (Astra, PR 724): the way out failed, the learner deleted their words, and the next Home brought them back.
test('words deleted after a line failed to open do not come back, on this Home or the next', async (t) => {
	const { page } = await openApp(t, { open });
	const blockSwitch = () => page.evaluate((key) => {
		const { setItem } = Storage.prototype;
		Storage.prototype.setItem = function (name, value) {
			if (name === key) { Storage.prototype.setItem = setItem; throw new Error('full'); }
			return setItem.call(this, name, value);
		};
	}, appConfig.chatConversationStorageKey);
	const failThenDelete = async () => {
		await page.locator('#message').fill('Private words to delete');
		await blockSwitch();
		await goalLine(page).click();
		await expect(next(page).getByRole('alert')).toBeVisible();
		await page.locator('#message').fill('');
	};
	await failThenDelete();
	await page.reload();
	await expect(goalLine(page)).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('');
	await failThenDelete();
	await goalLine(page).click();
	await expect(page.getByText('What do you think happens?')).toBeVisible();
	await page.getByRole('button', { name: 'Home', exact: true }).click();
	await expect(goalLine(page)).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('');
});

test('a room name with no spaces breaks over lines and never makes Home scroll sideways', async (t) => {
	const title = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
	const { page } = await openApp(t, { maps: [{ ...due, due: [{ ...due.due[0], title }] }], viewport: { width: 320, height: 640 } });
	await expect(next(page).getByRole('button', { name: `Ready to check: ${title}` })).toBeVisible();
	assert.ok(await page.locator('.conversation-layout').evaluate((layout) => layout.scrollWidth <= layout.clientWidth));
});

test('closing Your maps gives focus back to the link on the shelf that opened it', async (t) => {
	const { page } = await openApp(t, { maps: [due] });
	const link = page.getByRole('button', { name: 'Your maps' });
	await link.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('#maps-page')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(link).toBeFocused();
});

test('a returning guest with no unfinished goal still gets Begin, and the page says which conversation is on screen', async (t) => {
	const { page } = await openApp(t, { guest: true, maps: [] });
	await expect(begin(page)).toBeVisible();
	await expect(next(page)).toHaveCount(0);
	const asked = page.waitForRequest((each) => new URL(each.url()).pathname === '/api/maps');
	await page.reload();
	assert.match(new URL((await asked).url()).searchParams.get('open'), new RegExp(`^${userId}:`));
});

test('the longest goal takes one line on the first screen, whole for a screen reader, and nothing runs off the side', async (t) => {
	const goal = 'Explain why water moves toward the side with more dissolved in it, '.repeat(4).slice(0, 200);
	for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
		const { page } = await openApp(t, { guest: true, open: { ...open, goal }, viewport });
		const line = next(page).getByRole('button', { name: `Continue: ${goal}` });
		await expect(line).toBeInViewport({ ratio: 1 });
		assert.equal((await line.boundingBox()).height, 44);
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
	}
});
