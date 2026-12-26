import { test } from 'node:test';
import { expect, home, openApp, placedRooms } from './map-browser.mjs';

const roomShown = (page) => page.getByRole('region', { name: /^Room: / });
/** Holds each room link until the test lets it go, and says when its answer has reached the page. */
async function holdLinks(page) {
	const waiting = [];
	await page.route('**/map/link', async (route) => {
		await new Promise((resolve) => { waiting.push(resolve); });
		return route.fallback();
	});
	return async (press, leave) => {
		await press();
		await expect.poll(() => waiting.length).toBe(1);
		await leave();
		const answered = page.waitForResponse((response) => response.url().endsWith('/map/link'));
		waiting.pop()();
		await answered;
		await page.waitForTimeout(300);
		await expect(roomShown(page), 'the late room does not take the learner there').toHaveCount(0);
		await expect(page.getByText(/could not open|did not open/)).toHaveCount(0);
	};
}

// A slow room pulled the learner back after they had gone elsewhere (Astra, PR 641).
for (const [key, rooms] of [['Start the room', undefined], ['Start the check', ['base-case']], ['row', ['base-case', 'recursive-step']]]) {
	test(`Home's desk: another page calls off a room still opening (${key})`, async (t) => {
		const { page } = await openApp(t, { library: true, due: rooms && await placedRooms(t, rooms) });
		const start = key === 'row' ? page.locator('.home-desk-row') : page.getByRole('button', { name: new RegExp(`^${key}`) });
		const history = page.locator('#history-dialog');
		await (await holdLinks(page))(() => start.click(), async () => {
			await page.locator('#menu-trigger').click();
			await page.locator('#history-trigger').click();
			await expect(history).toBeVisible();
		});
		await expect(history).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(start).toBeEnabled();
		await expect(start).not.toHaveAttribute('aria-busy', 'true');
		await page.unroute('**/map/link');
		await start.click();
		await expect(roomShown(page)).toBeVisible();
		await expect(page.locator('#conversation-title'), 'focus goes to the opened room').toBeFocused();
	});
}

for (const [name, trigger, key, leave] of [
	['closing the map page', '#map-trigger', '#skill-map-practice', (page) => page.keyboard.press('Escape')],
	['picking another room', '#map-trigger', '#skill-map-practice', (page) => page.locator('.skill-map-room[data-id="recursive-step"] button').click()],
	['closing Your words', '#journal-trigger', '.journal-try', (page) => page.locator('#journal-close').click()],
]) {
	test(`${name} calls off a room still opening`, async (t) => {
		const { page } = await openApp(t, { due: await placedRooms(t) });
		await page.route('**/journal', (route) => route.fulfill({ json: { journal: { title: 'Recursion', other: [],
			rooms: [{ id: 'base-case', title: 'Base case', entries: [], due: true }] } } }));
		await page.locator('#menu-trigger').click();
		await page.locator(trigger).click();
		await (await holdLinks(page))(() => page.locator(key).click(), () => leave(page));
	});
}

// The latest press wins: two rooms pressed on one page raced, and the first to answer opened (Astra, PR 642).
const due = (id, title) => ({ id, title, entries: [], due: true });
const row = (page) => page.locator('.home-desk-row');
const lead = (page) => page.getByRole('button', { name: /^Start the check/ });
const again = (index) => (page) => page.locator('.journal-try').nth(index);
for (const [name, first, second, trigger] of [
	['the lead check, then a row on Home\'s desk', { key: lead, room: 'recursive-step' }, { key: row, room: 'base-case', title: 'Base case' }],
	['a row, then the lead check on Home\'s desk', { key: row, room: 'base-case' }, { key: lead, room: 'recursive-step', title: 'Recursive step' }],
	['two rooms in Your words', { key: again(0), room: 'base-case' }, { key: again(1), room: 'recursive-step', title: 'Recursive step' }, '#journal-trigger'],
]) for (const fails of [false, true]) {
	test(`${name}: the later press opens, and the earlier one ${fails ? 'failing' : 'answering'} late says nothing`, async (t) => {
		const { page } = await openApp(t, { library: true, due: await placedRooms(t, ['base-case', 'recursive-step']) });
		await page.route('**/journal', (route) => route.fulfill({ json: { journal: { title: 'Recursion', other: [],
			rooms: [due('base-case', 'Base case'), due('recursive-step', 'Recursive step')] } } }));
		if (trigger) {
			await page.locator('#menu-trigger').click();
			await page.locator(trigger).click();
		}
		const held = new Map();
		await page.route('**/map/link', async (route, request) => {
			const fail = await new Promise((resolve) => { held.set(request.postDataJSON().roomId, resolve); });
			return fail ? route.abort() : route.fallback();
		});
		await first.key(page).click();
		await expect.poll(() => held.has(first.room)).toBe(true);
		await second.key(page).click();
		await expect.poll(() => held.has(second.room)).toBe(true);
		await expect(first.key(page)).toBeEnabled();
		const ended = page.waitForEvent(fails ? 'requestfailed' : 'requestfinished', (request) => request.url().endsWith('/map/link'));
		held.get(first.room)(fails);
		await ended;
		await page.waitForTimeout(300);
		await expect(roomShown(page)).toHaveCount(0);
		await expect(page.getByText(/could not open|did not open|Try again/)).toHaveCount(0);
		held.get(second.room)(false);
		await expect(page.getByRole('region', { name: `Room: ${second.title}` })).toBeVisible();
	});
}
