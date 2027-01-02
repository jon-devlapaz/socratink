import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { expect, homeHeading, openApp, watchHome } from './home-browser.mjs';

// How Home arrives, in a real browser with the server's routes scripted. Failure cases: Home stays blank when the session hangs
// or the script fails; the plain Home shows first and the page is then swapped; Home moves after it showed; the library comes back.

test('with skill maps off, Home is the plain composer', async (t) => {
	const { page } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	assert.equal(await page.locator('.discovery').count(), 0);
	assert.equal(await page.locator('#message').getAttribute('placeholder'), 'e.g. recursion, or why tides happen');
});
test('a learner sees the plain Home, not a blank page, when the session does not start', async (t) => {
	const { page } = await openApp(t, { session: 'hangs' });
	assert.equal(await page.evaluate(() => document.documentElement.dataset.homeWaits), 'on', 'Home waits at first');
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	await expect(page.locator('#message')).toBeVisible();
	assert.equal(await page.locator('.discovery').count(), 0);
});
test('Settings washes the page with ink, not black, so light paper stays warm; dark goes black', async (t) => {
	const { page } = await openApp(t, { library: false });
	const overlay = page.locator('[data-slot="dialog-overlay"]');
	await page.locator('#settings-trigger').click();
	await expect(overlay).toBeVisible();
	const light = await overlay.evaluate((node) => getComputedStyle(node).backgroundColor);
	assert.notEqual(light, 'rgba(0, 0, 0, 0.5)', 'no black at 50% over the cream');
	assert.match(light, /\/ 0\.2\)$/, `ink at 20%, got ${light}`);
	await page.emulateMedia({ colorScheme: 'dark' });
	// The new scheme lands on a later frame; wait for it rather than read the first one.
	await expect.poll(() => overlay.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0.72)');
});
// Slow-4G audit, 2026-12-14: on a slow phone the first visit showed the plain Home and then swapped the whole page
// (layout shift 0.45), and Home slid 18px up after it showed.
test('on a slow phone Home lands once: the plain Home never shows first, however late the script', async (t) => {
	// The wait ended by itself 3 s after the first paint, before a slow phone had run the page's script.
	const { page } = await openApp(t, { init: watchHome, late: { script: 3_500 } });
	await expect(homeHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => window.homeSeen.plain), false, 'the plain Home showed first');
});
test('a page whose script cannot load shows Home at once, not after the wait', async (t) => {
	const { page } = await openApp(t, { session: 'hangs', scriptFails: true });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible({ timeout: 2_000 });
});
test('once the session answers, its time limit no longer ends the wait for Home', async (t) => {
	// The 5 s limit kept running after the session answered, so a desk still on its way at 5 s lost to the plain Home.
	const { page } = await openApp(t, { init: watchHome, late: { session: 4_500, maps: 1_500 } });
	await expect(homeHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => window.homeSeen.plain), false, 'the plain Home showed first');
});
// Either can land last on a busy machine. Until both have, Home is not on the page.
for (const [last, late] of [['map list', { maps: 300 }], ['conversation', { history: 300 }]]) {
	test(`Home lands where it stays when the ${last} comes last: it does not ease its bottom space`, async (t) => {
		const { page } = await openApp(t, { init: watchHome, motion: true, late });
		await expect(homeHeading(page)).toBeVisible();
		await page.waitForTimeout(600);
		const tops = await page.evaluate(() => window.homeSeen.stageTops);
		assert.ok(tops.length > 5, `only ${tops.length} frames seen`);
		assert.equal(Math.max(...tops) - Math.min(...tops), 0, `Home moved after it showed: ${[...new Set(tops)].join(', ')}`);
	});
}
test('Home is a question and a box: it asks for no library, offers none, and a guest minted now waits for no map list', async (t) => {
	const { page, asked } = await openApp(t, { fresh: true, late: { session: 1_000, maps: 1_500 } });
	await expect(homeHeading(page)).toBeVisible();
	assert.equal(await page.getByText(/library/i).count(), 0);
	const api = asked.filter((line) => line.includes(' /api/') && !line.includes(appConfig.chatAgentPath));
	assert.ok(!api.some((line) => line.includes('/library')), api.join(', '));
	assert.ok(!api.includes(`GET ${appConfig.mapsPath}`), `a new guest's Home asked for maps: ${api.join(', ')}`);
});
test('an invite link does not hold Home: it lands while the claim is still on its way', async (t) => {
	// Pilot learners open invite links (/?invite=<code>), and Home waited for the claim: one more round trip, and a
	// claim that never answered kept Home away for good.
	const { page, asked } = await openApp(t, { invite: 'hangs', path: '/?invite=pilot-a1b2c3' });
	await expect(homeHeading(page)).toBeVisible();
	assert.ok(asked.includes(`POST ${appConfig.sessionPath}/invite`), 'the invite is still claimed');
});
test('with skill maps off, Home shows before the composer mounts, so it never turns on hidden', async (t) => {
	const { page } = await openApp(t, { library: false, init: () => {
		const fetchFirst = window.fetch;
		window.fetchLog = [];
		window.fetch = (input, ...rest) => {
			window.fetchLog.push(`${new URL(String(input instanceof Request ? input.url : input), location.href).pathname} ${document.documentElement.dataset.homeWaits}`);
			return fetchFirst(input, ...rest);
		};
	} });
	await expect(page.locator('#message')).toBeEnabled();
	// The conversation load can turn the composer on before React's effects run, so Home must already show.
	const load = (await page.evaluate(() => window.fetchLog)).find((line) => line.startsWith(`${appConfig.chatAgentPath}/`));
	assert.match(load, / undefined$/);
});
// History became a drawer like Settings (Jon, 2027-01-01: "Sheet"). Failure cases: it still opens as a full page with no
// zoom; the page behind it is not washed; it is wider than the screen on a phone.
test('History opens like Settings: a card that scales in over the washed page, a drawer from the bottom on a phone', async (t) => {
	const { page } = await openApp(t, { library: false, motion: true, viewport: { width: 1440, height: 900 } });
	await page.locator('#history-trigger').click();
	const dialog = page.locator('#history-dialog');
	await expect(dialog).toBeVisible();
	assert.equal(await dialog.evaluate((node) => getComputedStyle(node).animationName), 'drawer-card-in');
	assert.match(await page.locator('[data-slot="dialog-overlay"]').evaluate((node) => getComputedStyle(node).backgroundColor), /\/ 0\.2\)$/);
	const card = await dialog.boundingBox();
	assert.ok(card && card.width <= 512 && card.height < 900, `a card, not the page (${card?.width}x${card?.height})`);
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.locator('#history-trigger').click();
	await expect(dialog).toBeVisible();
	assert.equal(await dialog.evaluate((node) => getComputedStyle(node).animationName), 'drawer-in');
	await expect(dialog.getByRole('button', { name: 'Close History' })).toBeVisible();
	await dialog.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
	const drawer = await dialog.boundingBox();
	assert.ok(drawer && drawer.width === 390 && Math.abs(drawer.y + drawer.height - 844) < 1, 'a drawer on the foot of the screen, edge to edge');
});
	await page.locator('#history-trigger').click();
	const dialog = page.locator('#history-dialog');
	await expect(dialog).toBeVisible();
	assert.equal(await dialog.evaluate((node) => getComputedStyle(node).getPropertyValue('--tw-enter-scale').trim()), '1');
	assert.equal(await page.locator('[data-slot="dialog-overlay"]').evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
});
