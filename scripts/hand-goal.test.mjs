import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp } from './home-browser.mjs';

// The page's goals written by hand over the empty writing field (hand-goal.tsx), in a real browser. Failure cases: a goal
// shown twice, in type and by hand; the learner's own words under a goal; an old goal left when the next one comes; a goal
// lost because the pen can't write it or never came; handwriting running into Send.

const offered = ['Explain which way water moves', 'Know why a cell doesn’t burst', 'Decide when salt water harms a cell'];
const page5 = { name: 'Chapter 5.txt', mimeType: 'text/plain', buffer: Buffer.from('Osmosis moves water. It crosses a membrane.') };

async function withGoals(t, { goals = offered, before, ...options } = {}) {
	const app = await openApp(t, { fresh: true, motion: true, goals: () => ({ json: { goals } }), ...options });
	await before?.(app.page);
	await app.page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await app.page.locator('.tray input[type=file]').setInputFiles(page5);
	return app.page;
}
const hand = (page) => page.locator('.hand-goal');
/** The words the pen was given. */
const written = (page) => hand(page).locator('canvas');
const next = (page) => page.getByRole('button', { name: 'Another goal' });
/** Whether the field shows the goal in type. */
const typed = (page) => page.locator('#message').evaluate((input) => !/, 0\)$|^transparent$/.test(getComputedStyle(input, '::placeholder').color));
/** How much ink the pen has put down. */
const inked = (page) => hand(page).evaluate((goal) => {
	const canvas = goal.querySelector('canvas');
	if (!canvas?.width) return 0;
	const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
	let marks = 0;
	for (let i = 3; i < data.length; i += 4) if (data[i]) marks++;
	return marks;
});
/** The ink once it stops growing. */
async function dry(page) {
	let last = -1;
	await expect.poll(async () => { const now = await inked(page); const same = now > 0 && now === last; last = now; return same; }, { intervals: [300], timeout: 8_000 }).toBe(true);
	return last;
}

test('every goal is written by hand as it comes up, once, and the next one starts at once', async (t) => {
	const page = await withGoals(t);
	const field = page.locator('#message');
	await expect(written(page)).toHaveText(offered[0]);
	const early = await inked(page);
	assert.equal(await typed(page), false);
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	assert.ok(await dry(page) > early * 1.2, 'the pen was still writing');
	for (const goal of [offered[1], offered[2], offered[0]]) {
		await next(page).click();
		await expect(written(page)).toHaveText(goal.replace('’', '\''));
		await expect(written(page)).toHaveCount(1);
		const start = await inked(page);
		assert.ok(await dry(page) > start * 1.2, `${goal} was written, not shown`);
	}
	// Turned on in the middle of a goal, the pen leaves it.
	await next(page).click();
	await next(page).click();
	await expect(written(page)).toHaveText(offered[2]);
	await expect(hand(page)).toHaveAttribute('aria-hidden', 'true');
	assert.equal(await typed(page), false);
});

test('the learner’s own words are never under a goal, and a press on it reaches the field', async (t) => {
	const page = await withGoals(t);
	const field = page.locator('#message');
	await expect(written(page)).toHaveText(offered[0]);
	const { x, y } = await hand(page).boundingBox();
	await page.mouse.click(x + 20, y + 10);
	await expect(field).toBeFocused();
	await page.keyboard.type('W');
	await expect(hand(page)).toBeHidden();
	await field.fill('');
	await expect(hand(page)).toBeVisible();
	await page.keyboard.press('ArrowRight');
	await expect(field).toHaveValue(offered[0]);
	await expect(hand(page)).toBeHidden();
});

test('a page taken out takes its handwriting with it', async (t) => {
	const page = await withGoals(t);
	await expect(written(page)).toHaveText(offered[0]);
	await page.locator('.tray-tab').click();
	await page.getByRole('button', { name: 'Take it out' }).click();
	await expect(hand(page)).toBeEmpty();
	await expect.poll(() => typed(page)).toBe(true);
});

test('a goal the pen has no letters for comes in type, and the next one is written', async (t) => {
	const page = await withGoals(t, { goals: ['Prove that x² ≥ 0 for every real x', offered[0], '解释为什么'] });
	await expect(page.locator('#message')).toHaveAttribute('placeholder', /^Prove/);
	await expect.poll(() => typed(page)).toBe(true);
	await expect(hand(page)).toBeEmpty();
	await next(page).click();
	await expect(written(page)).toHaveText(offered[0]);
	assert.equal(await typed(page), false);
	await next(page).click();
	await expect.poll(() => typed(page)).toBe(true);
	await expect(hand(page)).toBeEmpty();
});

for (const [what, stop] of [['never comes', () => {}], ['can’t be fetched', (route) => route.abort()]]) test(`goals come in type when the pen ${what}`, async (t) => {
	const page = await withGoals(t, { before: (page) => page.route(/caveat|bundle-.*\.js/, stop) });
	await expect(page.locator('#message')).toHaveAttribute('placeholder', offered[0]);
	await expect.poll(() => typed(page), { timeout: 3_000 }).toBe(true);
	await expect(hand(page)).toBeEmpty();
});

test('with Reduce Motion a goal is there at once, written', async (t) => {
	const page = await withGoals(t, { before: (page) => page.emulateMedia({ reducedMotion: 'reduce' }) });
	await expect(written(page)).toHaveText(offered[0]);
	const first = await inked(page);
	await page.waitForTimeout(500);
	assert.ok(first > 0);
	assert.equal(await inked(page), first);
});

test('the longest goal by hand stands clear of Send on the shortest phone, and still does when the text grows', async (t) => {
	const wide = 'Explain why the committee MWMWMW thought WMWMWM essays were unfair to every MWMW';
	const page = await withGoals(t, { goals: [wide], viewport: { width: 320, height: 568 } });
	await expect(written(page)).toHaveText(wide);
	const spare = () => page.evaluate(() => document.querySelector('.composer-send').getBoundingClientRect().top - document.querySelector('.hand-goal').getBoundingClientRect().bottom);
	await expect.poll(spare).toBeGreaterThanOrEqual(0);
	await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
	await expect.poll(spare).toBeGreaterThanOrEqual(0);
});
