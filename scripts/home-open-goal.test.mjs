import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp, userId } from './home-browser.mjs';

// Failure case: a learner left a goal from their page before its written question, went Home, and found no sign of the
// lesson: a guest saw the first-time screen. Real browser, scripted routes; Home's words are held in home-desk.test.mjs.
const open = { id: `${userId}:goal`, goal: 'Explain why water moves toward the side with more dissolved in it', at: '2026-12-12T09:00:00.000Z' };
const due = { id: `${userId}:map`, title: 'Recursion', cleared: 0, rooms: 1, lastActiveAt: '2026-12-13T09:00:00.000Z',
	due: [{ id: 'a', title: 'Base case', at: '2026-12-10T09:00:00.000Z' }], shape: { rooms: [{ id: 'a', state: 'open', goal: true, due: true }], doors: [] } };
const begin = (page) => page.getByRole('heading', { name: 'What would you like to understand?' });

test('one tap on Home goes back to the chat of a goal left unfinished, and sends nothing', async (t) => {
	const { page, posts } = await openApp(t, { guest: true, open });
	await expect(page.getByRole('heading', { level: 1, name: 'Pick up where you left off' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'What would you like to understand?' })).toBeVisible();
	const [request] = await Promise.all([page.waitForRequest((each) => each.url().includes(encodeURIComponent(open.id))),
		page.locator('.home-desk-card').getByRole('button', { name: 'Continue' }).click()]);
	assert.equal(request.method(), 'GET');
	await expect(page.getByText('What do you think happens?')).toBeVisible();
	await expect(page.getByText(open.goal)).toBeVisible();
	assert.deepEqual(posts, []);
});

test('the row under a check that is due goes back to the same chat', async (t) => {
	const { page, posts } = await openApp(t, { open, maps: [due] });
	await expect(page.locator('.home-desk-card')).toContainText('Base case');
	await page.getByRole('region', { name: 'Not finished yet' }).getByRole('button').click();
	await expect(page.getByText('What do you think happens?')).toBeVisible();
	assert.deepEqual(posts, []);
});

// Failure case: the tap opened the goal's chat and left the words in Home's composer under a blank Home nothing leads back to.
for (const [way, maps, key] of [['card', [], (page) => page.locator('.home-desk-card').getByRole('button', { name: 'Continue' })],
	['row', [due], (page) => page.getByRole('region', { name: 'Not finished yet' }).getByRole('button')]]) {
	test(`words typed on Home wait for the next Home when the goal's ${way} is tapped`, async (t) => {
		const { page, posts } = await openApp(t, { open, maps });
		const words = 'A long question I was half way through';
		await page.locator('#message').fill(words);
		await key(page).click();
		await expect(page.getByText('What do you think happens?')).toBeVisible();
		await expect(page.locator('#message')).toHaveValue('');
		await page.getByRole('button', { name: 'Home', exact: true }).click();
		await expect(page.locator('.home-desk-card')).toBeVisible();
		await expect(page.locator('#message')).toHaveValue(words);
		assert.deepEqual(posts, []);
	});
}

test('a returning guest with no unfinished goal still gets Begin, and the page says which conversation is on screen', async (t) => {
	const { page } = await openApp(t, { guest: true, maps: [] });
	await expect(begin(page)).toBeVisible();
	await expect(page.locator('.home-desk')).toHaveCount(0);
	const asked = page.waitForRequest((each) => new URL(each.url()).pathname === '/api/maps');
	await page.reload();
	assert.match(new URL((await asked).url()).searchParams.get('open'), new RegExp(`^${userId}:`));
});

test('the longest goal keeps its key on the first screen, and nothing runs off the side', async (t) => {
	const goal = 'Explain why water moves toward the side with more dissolved in it, '.repeat(4).slice(0, 200);
	for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
		const { page } = await openApp(t, { guest: true, open: { ...open, goal }, viewport });
		await expect(page.locator('.home-desk-card').getByRole('button', { name: 'Continue' })).toBeInViewport({ ratio: 1 });
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
		const [text, card] = await Promise.all(['.home-desk-card-text', '.home-desk-card'].map((part) => page.locator(part).boundingBox()));
		assert.ok(text.width > card.width * 0.8, 'no empty column where a map cover would be');
	}
});
