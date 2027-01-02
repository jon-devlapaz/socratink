import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp } from './home-browser.mjs';

// The tray under a finger (tray.tsx, usePullDown). The lip that pulled it up from the foot of Begin is gone
// (2027-01-02): the + opens it. Failure cases: a tray caught part-way jumps; a pull on its head does not shut it, or a
// short one does; its top edge jumps when what is in it changes; focus is lost when it shuts.

const begin = (page) => page.getByRole('heading', { name: 'What would you like to understand?' });
const add = (page) => page.locator('.tray-open');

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

test('a tray caught part-way through a slide goes on from where it was, and one on its way out is out of the way', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	await expect(add(page)).toBeEnabled();
	await page.addStyleTag({ content: '.tray { transition-duration: 4s !important; transition-timing-function: linear !important; }' });
	const seen = await page.evaluate(async () => {
		const sheet = document.querySelector('dialog.tray');
		const add = document.querySelector('.tray-open');
		const head = sheet.querySelector('.tray-head');
		const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		const top = () => sheet.getBoundingClientRect().top;
		// Scripted pointers cannot be captured.
		head.setPointerCapture = () => {};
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
		add.click();
		await wait(1500);
		const opening = await grab(head);
		sheet.close();
		await wait(700);
		const press = document.elementFromPoint(150, 30).closest('dialog, .tray-shade');
		return { opening, press };
	});
	assert.ok(Math.abs(seen.opening + 10) < 6, `caught while opening it moved ${seen.opening}px for the finger's -10`);
	assert.equal(seen.press, null, 'a press on the page reaches the page while the tray slides out');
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

test('focus goes back to the + that opened the sheet', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await expect(add(page)).toBeEnabled();
	// Safari puts no focus on a key a finger presses, so the browser has nowhere to send it back to.
	await add(page).evaluate((key) => { document.activeElement.blur(); key.click(); });
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(add(page)).toBeFocused();
});
