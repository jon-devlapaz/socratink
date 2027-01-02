import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { expect, openApp, userId } from './home-browser.mjs';

// Astra's second read of PR 758, 2026-12-29: Archive is the one way to take back a goal kept by mistake, but the Home already
// open behind the map still offered its check, and pressing it opened one. Only a reload took it away. Real browser, scripted routes.
const id = `${userId}:swell`;
const goal = 'Explain why a cell swells in fresh water';
const at = '2026-12-10T09:00:00.000Z';
const listing = { id, title: goal, cleared: 0, rooms: 1, lastActiveAt: at, due: [{ id: 'a', title: goal, at, question: 'Why does it swell?' }],
	shape: { rooms: [{ id: 'a', state: 'open', goal: true, due: true }], doors: [] } };
const map = { map: { id, goal, targetLevel: 4, clearedCount: 0, doors: [], otherBranches: [],
	rooms: [{ id: 'a', goal: true, state: 'open', here: true, visited: true, helped: false, title: goal, canDo: 'Say why it swells', marks: ['own'] }] } };

/** Home with one goal ready to check, then that goal's map, archived. `lists`: 'fails' once the map is archived. */
async function archived(t, { lists } = {}) {
	const maps = [{ ...listing }];
	const { page } = await openApp(t, { maps, chats: { [id]: { map } } });
	let failing = false;
	await page.route(`**${appConfig.mapsPath}*`, (route) => failing ? route.fulfill({ status: 500, json: {} }) : route.fallback());
	await page.route(`**${appConfig.mapsPath}/*`, async (route) => {
		Object.assign(maps[0], route.request().postDataJSON());
		failing = lists === 'fails';
		await route.fulfill({ json: { saved: true } });
	});
	const check = page.getByRole('button', { name: `Ready to check: ${goal}` });
	await expect(check).toBeVisible();
	await page.getByRole('button', { name: /^Your maps/ }).click();
	await page.locator('#maps-list button').first().click();
	await page.getByRole('button', { name: 'Manage map' }).click();
	await page.getByRole('button', { name: 'Archive' }).click();
	await expect(page.locator('#skill-map-news')).toHaveText(`${goal} moved to Archived. Your answers are kept.`);
	return { page, check };
}
/** What Home offers the moment the page over it closes, with no wait for it to catch up. */
const offered = async (page, check) => {
	await expect(page.getByRole('dialog')).toHaveCount(0);
	return check.count();
};

test('Archive takes the check off the Home behind the map', async (t) => {
	const { page, check } = await archived(t);
	await page.getByRole('button', { name: 'Done' }).click();
	expect(await offered(page, check)).toBe(0);
	await expect(page.locator('#message')).toBeVisible();
});

test('Undo on the map puts the check back on Home', async (t) => {
	const { page, check } = await archived(t);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(page.locator('#skill-map-news')).toHaveText(`${goal} is back in Your maps.`);
	await page.getByRole('button', { name: 'Done' }).click();
	expect(await offered(page, check)).toBe(1);
});

test('Restore in Your maps puts the check back on Home', async (t) => {
	const { page, check } = await archived(t);
	await page.getByRole('button', { name: 'Done' }).click();
	expect(await offered(page, check)).toBe(0);
	// Home's Your maps still leads to a map that is only archived: the drawer has no Map since 2027-01-02.
	await page.getByRole('button', { name: /^Your maps/ }).click();
	await page.locator('#maps-archived').getByRole('button', { name: /Restore/ }).click();
	await expect(page.locator('#maps-news')).toHaveText(`${goal} is back in Your maps.`);
	await page.locator('#maps-close').click();
	expect(await offered(page, check)).toBe(1);
});

test('when Home cannot read its maps again, it offers no check rather than an archived one', async (t) => {
	const { page, check } = await archived(t, { lists: 'fails' });
	await page.getByRole('button', { name: 'Done' }).click();
	expect(await offered(page, check)).toBe(0);
});
