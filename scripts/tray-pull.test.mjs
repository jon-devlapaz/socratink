import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp } from './home-browser.mjs';

// The tray under a finger (tray.tsx, usePullUp and usePullDown). Failure cases: the lip and the tray read as two things;
// a tray caught part-way jumps; something behind it is pressed or sent while it is held; its top edge jumps when what is
// in it changes.

const begin = (page) => page.getByRole('heading', { name: 'What would you like to understand?' });
const lip = (page) => page.locator('.tray-lip').getByRole('button');
const add = (page) => page.locator('.tray-lip').getByRole('button', { name: 'Add pages' });

test('with Reduce Motion a pull shuts the tray without carrying it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	const rest = (await tray.boundingBox()).y;
	await page.mouse.move(60, rest + 40);
	await page.mouse.down();
	await page.mouse.move(60, rest + 300, { steps: 5 });
	assert.equal((await tray.boundingBox()).y, rest);
	await page.mouse.up();
	await expect(tray).toBeHidden();
});

test('the tray comes up with the finger that pulls the lip, and is one sheet with it', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	const tray = page.locator('dialog.tray');
	await expect(lip(page)).toBeEnabled();
	const { x, y, height } = await lip(page).boundingBox();
	const top = () => tray.evaluate((sheet) => sheet.getBoundingClientRect().top);
	const pull = async (distance) => {
		await page.mouse.move(x + 60, y + 10);
		await page.mouse.down();
		await page.mouse.move(x + 60, y + 10 - distance, { steps: 5 });
		assert.ok(Math.abs(await top() - (y - distance)) < 2, `${await top()} is not ${distance}px above ${y}`);
		// A finger that rests carries no flick.
		await page.waitForTimeout(120);
		await page.mouse.move(x + 60, y + 10 - distance);
		await page.mouse.up();
	};
	const paper = (part, pseudo) => page.locator(part).evaluate((node, pseudo) => getComputedStyle(node, pseudo).backgroundColor, pseudo);
	for (const colorScheme of ['light', 'dark']) {
		await page.emulateMedia({ colorScheme });
		assert.equal(await paper('.tray-lip button', '::after'), await paper('.tray-body'));
	}
	// The words the finger is on are the same words, in the same place, once the sheet has them.
	const words = (part) => page.locator(part).evaluate((node) => {
		const range = document.createRange();
		range.selectNodeContents(node);
		const { left, top, width } = range.getBoundingClientRect();
		return [left, top, width].map(Math.round);
	});
	// Shut, the sheet first slides to its place under the lip, unseen.
	await expect.poll(() => tray.evaluate((sheet) => sheet.getAnimations().length)).toBe(0);
	assert.deepEqual(await words('.tray-head-lip'), await words('.tray-lip span'));
	await pull(40);
	await expect(tray).toBeHidden();
	assert.equal(await tray.evaluate((sheet) => sheet.open), false);
	await pull(180);
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeVisible();
	// The lip's words are the sheet's heading, and a tap on them shuts it. Only a tap: a pull let go early does not.
	const heading = tray.locator('.tray-head-lip');
	await expect(heading).toHaveCSS('opacity', '1');
	await expect.poll(() => tray.evaluate((sheet) => sheet.getAnimations().length)).toBe(0);
	const rest = await top();
	await page.mouse.move(x + 60, rest + 20);
	await page.mouse.down();
	await page.mouse.move(x + 60, rest + 50, { steps: 5 });
	await page.waitForTimeout(120);
	await page.mouse.up();
	assert.equal(await tray.evaluate((sheet) => sheet.open), true);
	await expect.poll(top).toBe(rest);
	await page.mouse.click(x + 60, rest + 20);
	await expect(tray).toBeHidden();
	await lip(page).click();
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeVisible();
	assert.ok(height >= 44);
});

test('while a finger holds the tray part-way up, nothing behind it can be pressed, scrolled or sent', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	const tray = page.locator('dialog.tray');
	const field = page.locator('#message');
	await field.fill('Why do tides happen?');
	const { x, y } = await lip(page).boundingBox();
	const box = await field.boundingBox();
	const behind = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y).className, [box.x + 20, box.y + 20]);
	const stopped = (type) => page.evaluate((type) => !document.body.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })), type);
	await page.mouse.move(x + 60, y + 10);
	await page.mouse.down();
	await page.mouse.move(x + 60, y - 60, { steps: 5 });
	assert.equal(await behind(), 'tray-shade');
	assert.deepEqual([await stopped('wheel'), await stopped('touchmove')], [true, true]);
	await page.keyboard.press('ControlOrMeta+Enter');
	await page.keyboard.type('x');
	await page.waitForTimeout(150);
	await expect(field).toHaveValue('Why do tides happen?');
	assert.equal(posts.length, 0);
	// A short pull gives the page back at once, and the first press of the lip after it opens the tray.
	await page.mouse.move(x + 60, y - 10);
	await page.waitForTimeout(120);
	await page.mouse.move(x + 60, y - 10);
	await page.mouse.up();
	assert.notEqual(await behind(), 'tray-shade');
	assert.equal(await stopped('wheel'), false);
	await field.press('End');
	await page.keyboard.type('!');
	await expect(field).toHaveValue('Why do tides happen?!');
	await expect(tray).toBeHidden();
	await lip(page).focus();
	await page.keyboard.press('Enter');
	await expect(tray).toBeVisible();
});

test('a tray caught part-way through a slide goes on from where it was, and one on its way out is out of the way', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	await expect(lip(page)).toBeEnabled();
	await page.addStyleTag({ content: '.tray { transition-duration: 4s !important; transition-timing-function: linear !important; }' });
	const seen = await page.evaluate(async () => {
		const sheet = document.querySelector('dialog.tray');
		const lip = document.querySelector('.tray-lip button');
		const head = sheet.querySelector('.tray-head');
		const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		const top = () => sheet.getBoundingClientRect().top;
		// Scripted pointers cannot be captured.
		for (const each of [lip, head]) each.setPointerCapture = () => {};
		const point = (part, type, y) => part.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: 150, clientY: y, button: 0, bubbles: true }));
		const grab = async (part) => {
			const from = top();
			point(part, 'pointerdown', 500);
			point(part, 'pointermove', 490);
			const moved = top() - from;
			point(part, 'pointercancel', 490);
			await wait(50);
			return moved;
		};
		lip.click();
		await wait(1500);
		const opening = await grab(head);
		sheet.close();
		await wait(700);
		const press = document.elementFromPoint(150, 30).closest('dialog, .tray-shade');
		return { opening, closing: await grab(lip), shown: getComputedStyle(sheet).visibility, press };
	});
	assert.ok(Math.abs(seen.opening + 10) < 6, `caught while opening it moved ${seen.opening}px for the finger's -10`);
	assert.ok(Math.abs(seen.closing + 10) < 6, `caught while closing it moved ${seen.closing}px for the finger's -10`);
	assert.deepEqual([seen.shown, seen.press], ['visible', null]);
});

test('with Reduce Motion a pull on the lip needs the same distance as without', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const tray = page.locator('dialog.tray');
	await expect(lip(page)).toBeEnabled();
	const { x, y } = await lip(page).boundingBox();
	for (const [distance, opens] of [[34, false], [240, true]]) {
		await page.mouse.move(x + 60, y + 10);
		await page.mouse.down();
		await page.mouse.move(x + 60, y + 10 - distance, { steps: 4 });
		await page.waitForTimeout(120);
		await page.mouse.move(x + 60, y + 10 - distance);
		await page.mouse.up();
		assert.equal(await tray.evaluate((sheet) => sheet.open), opens);
	}
});

test('the sheet slides to its new height when what is in it changes, and does not jump', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.locator('dialog.tray');
	await expect.poll(() => tray.evaluate((sheet) => sheet.getAnimations().length)).toBe(0);
	const seen = await page.evaluate(async () => {
		const sheet = document.querySelector('dialog.tray');
		const top = () => sheet.getBoundingClientRect().top;
		const before = top();
		[...sheet.querySelectorAll('button')].find((each) => each.textContent === 'Paste words').click();
		await Promise.resolve();
		const [slide] = sheet.getAnimations();
		slide?.pause();
		if (slide) slide.currentTime = 0;
		const at = top();
		slide?.finish();
		return { jump: at - before, grew: before - top() };
	});
	assert.ok(Math.abs(seen.jump) < 1, `it jumped ${seen.jump}px`);
	assert.ok(seen.grew > 60, `it grew only ${seen.grew}px`);
});

test('a pull on the head shuts the tray, a short one lets it settle back', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	const top = async () => (await tray.boundingBox()).y;
	await expect.poll(async () => Math.round((await top()) * 10) === Math.round((await top()) * 10) && await tray.evaluate((each) => each.getAnimations().length)).toBe(0);
	const rest = await top();
	const pull = async (distance) => {
		await page.mouse.move(60, rest + 40);
		await page.mouse.down();
		await page.mouse.move(60, rest + 40 + distance, { steps: 5 });
		assert.ok(Math.abs(await top() - rest - distance) < 2, 'the tray is not under the finger');
		await page.waitForTimeout(120);
		await page.mouse.up();
	};
	await pull(40);
	await expect.poll(top).toBe(rest);
	await pull(260);
	await expect(tray).toBeHidden();
});

test('a pull cut off by the browser, or by a conversation starting, gives the page back', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	await expect(lip(page)).toBeEnabled();
	await page.locator('#message').fill('Why do tides happen?');
	const held = () => page.evaluate(() => document.querySelector('.tray-shade')?.hasAttribute('data-held') ?? false);
	const stopped = () => page.evaluate(() => !document.body.dispatchEvent(new Event('wheel', { bubbles: true, cancelable: true })));
	const { x, y } = await lip(page).boundingBox();
	const pull = async () => {
		await page.mouse.move(x + 60, y + 10);
		await page.mouse.down();
		await page.mouse.move(x + 60, y - 60, { steps: 4 });
		assert.deepEqual([await held(), await stopped()], [true, true]);
	};
	await pull();
	await lip(page).evaluate((key) => { for (let id = 0; id < 20; id += 1) if (key.hasPointerCapture(id)) key.releasePointerCapture(id); });
	await page.mouse.move(x + 60, y - 70);
	await expect.poll(held).toBe(false);
	assert.equal(await stopped(), false);
	await page.mouse.up();
	await expect(page.locator('dialog.tray')).toBeHidden();
	await pull();
	await page.evaluate(() => document.querySelector('#chat').requestSubmit());
	await expect(begin(page)).toBeHidden();
	await page.mouse.up();
	await expect.poll(stopped).toBe(false);
	await expect(page.locator('dialog.tray[open]')).toHaveCount(0);
});

test('focus goes back to the lip that opened the sheet', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await expect(lip(page)).toBeEnabled();
	// Safari puts no focus on a key a finger presses, so the browser has nowhere to send it back to.
	await lip(page).evaluate((key) => { document.activeElement.blur(); key.click(); });
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(lip(page)).toBeFocused();
});
