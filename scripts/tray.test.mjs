import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeFile } from '../src/ui/client/tray.ts';
import { expect, libraryHeading, openApp, userId } from './home-browser.mjs';

// The tray at the foot of Home (tray.tsx, tray.css), in a real browser with the server's routes scripted. Failure cases:
// a file sent anywhere before the learner is told so; a file or words lost on the way through another screen; a page
// typed into the tray thrown away; two trays at the foot of Home; a drop that opens the file over Socratink; the tray
// left standing over a conversation; a page that scrolls sideways.

const begin = (page) => page.getByRole('heading', { name: 'What would you like to understand?' });
const add = (page) => page.getByRole('button', { name: 'Add a file, photo or text' });
const chapter = { name: 'Chapter 5.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2_400_000, 1) };

async function drag(page, type, name = 'notes.txt', text = 'Osmosis') {
	await page.evaluate(([type, name, text]) => {
		const data = new DataTransfer();
		data.items.add(new File([text], name, { type: 'text/plain' }));
		const event = new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true });
		document.body.dispatchEvent(event);
		window.lastDragStopped = event.defaultPrevented;
	}, [type, name, text]);
	return page.evaluate(() => window.lastDragStopped);
}

test('a file goes in the tray, stays through another screen and comes out, and nothing is sent', async (t) => {
	const { page, posts, asked } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const before = asked.length;
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await expect(tray).toBeVisible();
	await expect(tray).toHaveAccessibleDescription('Only in this tab. Nothing is uploaded, and the tutor can’t use it yet.');
	const choosing = page.waitForEvent('filechooser');
	await tray.getByRole('button', { name: 'Choose a file' }).click();
	await (await choosing).setFiles(chapter);
	await expect(tray.getByText('PDF, 2.4 MB')).toBeVisible();
	await expect(tray.getByText('Starting a topic takes the file out.')).toBeVisible();
	await tray.getByRole('button', { name: 'Done' }).click();
	await expect(tray).toBeHidden();
	const full = page.getByRole('button', { name: 'In your tray: Chapter 5.pdf' });
	await expect(full).toBeFocused();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(full).toBeHidden();
	await page.goBack();
	await full.click();
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await expect(tray.getByRole('button', { name: 'Choose a file' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(add(page)).toBeVisible();
	assert.equal(posts.length, 0);
	assert.deepEqual(asked.slice(before).filter((each) => !each.startsWith('GET')), []);
});

test('words being pasted are kept when the tray shuts, and go back to their field when taken out', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	const field = tray.getByRole('textbox');
	await expect(field).toBeFocused();
	await expect(tray.getByRole('button', { name: 'Lay it in the tray' })).toBeDisabled();
	await field.fill('Osmosis is the movement of water.');
	await page.keyboard.press('Escape');
	await add(page).click();
	await expect(field).toHaveValue('Osmosis is the movement of water.');
	await tray.getByRole('button', { name: 'Lay it in the tray' }).click();
	await expect(tray.locator('.tray-sheet')).toHaveText('Osmosis is the movement of water.');
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await expect(field).toHaveValue('Osmosis is the movement of water.');
});

const verse = '\n    return 42\n';

async function layWords(page) {
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await tray.getByRole('textbox').fill(verse);
	await tray.getByRole('button', { name: 'Lay it in the tray' }).click();
	await tray.getByRole('button', { name: 'Done' }).click();
}

test('words in the tray outlast a reload exactly as pasted, and once taken out and cleared they stay gone', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	// Every way from a conversation back to Home is a reload (switchChatConversation).
	await page.reload();
	await page.getByRole('button', { name: 'In your tray: Your words' }).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await expect(tray.getByRole('textbox')).toHaveValue(verse);
	await tray.getByRole('textbox').fill('');
	await page.reload();
	await expect(add(page)).toBeVisible();
	await add(page).click();
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await expect(tray.getByRole('textbox')).toHaveValue('');
});

/** The session answers as `user` from now on, as it does once another tab signs in. */
const signedInAs = (page, user) => page.route('**/api/session', (route) => route.fulfill({ json: { kind: 'registered', library: true, aliases: [], ...user } }));

/** What the tray's key says it holds; the key is on the page on every Home, in view or not. */
const holds = (page) => page.locator('.tray-open');

test('another learner signing in from a second tab never finds what the last one left in the tray', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await signedInAs(page, { userId: 'someone-else' });
	await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add a file, photo or text');
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add a file, photo or text');
	await expect(page.getByText('return 42')).toHaveCount(0);
});

test('an empty tray left open under one account never keeps the next learner’s words for it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await signedInAs(page, { userId: 'someone-else' });
	await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add a file, photo or text');
});

test('words put in before the page notices someone else is here are kept for nobody else', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await signedInAs(page, { userId: 'someone-else' });
	await layWords(page);
	await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add a file, photo or text');
	assert.ok(!(await page.evaluate(() => JSON.stringify(sessionStorage))).includes('return 42'));
	await signedInAs(page, { userId });
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add a file, photo or text');
});

test('while a slow page finds out who is here, the tray covers what is in it and still takes a file', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	let slow;
	await page.route('**/api/session', async (route) => {
		await slow;
		await route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId } });
	});
	const slowSession = async () => {
		let answer;
		slow = new Promise((resolve) => { answer = resolve; });
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		return answer;
	};
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await layWords(page);
	let answer = await slowSession();
	await add(page).click();
	await expect(tray.getByText('One moment.')).toBeVisible();
	assert.ok(!(await page.locator('body').innerHTML()).includes('return 42'));
	await expect(tray.getByRole('button', { name: 'Take it out' })).toHaveCount(0);
	answer();
	await expect(tray.locator('.tray-sheet')).toContainText('return 42');
	await tray.getByRole('button', { name: 'Take it out' }).click();
	answer = await slowSession();
	await expect(tray.getByText('One moment.')).toBeVisible();
	await expect(tray.getByRole('textbox')).toHaveCount(0);
	await tray.locator('input[type=file]').setInputFiles(chapter);
	await expect(tray.getByText('Chapter 5.pdf')).toHaveCount(0);
	answer();
	await expect(tray.getByText('PDF, 2.4 MB')).toBeVisible();
});

test('a slow check that a newer one has overtaken neither covers the tray nor empties it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	let answer;
	const slow = new Promise((resolve) => { answer = resolve; });
	let asked = 0;
	await page.route('**/api/session', async (route) => {
		const first = !asked++;
		if (first) await slow;
		await route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId: first ? 'someone-before' : userId } });
	});
	await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
	await page.waitForTimeout(400);
	const full = page.getByRole('button', { name: 'In your tray: Your words' });
	await expect(full).toBeVisible();
	answer();
	await page.waitForTimeout(200);
	await expect(full).toBeVisible();
	assert.equal(asked, 2);
});

test('a check that fails keeps the tray covered until Try again finds the same learner', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	let fails = true;
	await page.route('**/api/session', (route) => fails ? route.fulfill({ status: 503, json: {} })
		: route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId } }));
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await expect(tray.getByText('Socratink couldn’t check who’s here. What’s in your tray is safe.')).toBeVisible();
	assert.ok(!(await page.locator('body').innerHTML()).includes('return 42'));
	fails = false;
	await tray.getByRole('button', { name: 'Try again' }).click();
	await expect(tray.locator('.tray-sheet')).toContainText('return 42');
});

test('words this browser cannot keep say so, and leaving asks first', async (t) => {
	const { page } = await openApp(t, { fresh: true, init: () => {
		const keep = Storage.prototype.setItem;
		Storage.prototype.setItem = function setItem(key, value) {
			if (key === 'socratink-tray') throw new DOMException('full', 'QuotaExceededError');
			keep.call(this, key, value);
		};
	} });
	await begin(page).waitFor();
	await layWords(page);
	const full = page.getByRole('button', { name: 'In your tray: Your words' });
	await full.click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await expect(tray.getByText('This browser couldn’t keep these words. Starting a topic takes them out.')).toBeVisible();
	const asked = page.waitForEvent('dialog');
	const leaving = page.evaluate(() => location.reload()).catch(() => {});
	const question = await asked;
	assert.equal(question.type(), 'beforeunload');
	await question.dismiss();
	await leaving;
	await expect(tray.locator('.tray-sheet')).toContainText('return 42');
});

test('a guest who signs in keeps the words in their tray', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await signedInAs(page, { userId: 'signed-in', aliases: [userId] });
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Your tray: Your words');
	// Taken out as the account, they do not come back from a copy the guest left.
	await holds(page).evaluate((key) => key.click());
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await tray.getByRole('textbox').fill('');
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add a file, photo or text');
});

test('with Reduce Motion a pull shuts the tray without carrying it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	const rest = (await tray.boundingBox()).y;
	await page.mouse.move(60, rest + 40);
	await page.mouse.down();
	await page.mouse.move(60, rest + 300, { steps: 5 });
	assert.equal((await tray.boundingBox()).y, rest);
	await page.mouse.up();
	await expect(tray).toBeHidden();
});

test('a dropped file lands in the tray instead of opening over the page, and a second one never replaces it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
	assert.equal(await drag(page, 'dragover'), true);
	await expect(tray.getByText('Let go to lay it here.')).toBeVisible();
	await drag(page, 'dragleave');
	await expect(tray).toBeHidden();
	await drag(page, 'dragover');
	assert.equal(await drag(page, 'drop'), true);
	await expect(tray.getByText('notes.txt', { exact: true })).toBeVisible();
	await drag(page, 'drop', 'other.txt');
	await expect(tray.getByRole('alert')).toHaveText(/one thing at a time/);
	await expect(tray.getByText('notes.txt', { exact: true })).toBeVisible();
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await drag(page, 'drop', 'empty.txt', '');
	await expect(tray.getByRole('alert')).toHaveText(/empty/);
});

test('a file dropped while the menu is open leaves the tray shut and does not open over the page', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.getByRole('button', { name: 'Menu' }).first().click();
	await page.getByRole('dialog', { name: 'Menu' }).waitFor();
	assert.equal(await drag(page, 'dragover'), true);
	assert.equal(await drag(page, 'drop'), true);
	await expect(page.getByRole('dialog', { name: 'Your tray' })).toBeHidden();
});

test('a pull on the head shuts the tray, a short one lets it settle back', async (t) => {
	const { page } = await openApp(t, { fresh: true, motion: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your tray' });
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

test('Home with the cards has one drawer at its foot, and the key in it opens the same tray', async (t) => {
	const { page } = await openApp(t, { fresh: true, viewport: { width: 320, height: 640 } });
	await begin(page).waitFor();
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	await expect(page.locator('.tray-lip')).toBeHidden();
	await page.getByRole('button', { name: 'Or name your own' }).click();
	await add(page).click();
	await expect(page.getByRole('dialog', { name: 'Your tray' })).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(add(page)).toBeInViewport();
});

test('the tray leaves with Home when a conversation begins', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.locator('#message').fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(begin(page)).toBeHidden();
	await expect(add(page)).toHaveCount(0);
	assert.equal(await drag(page, 'dragover'), false);
	await expect(page.getByRole('dialog', { name: 'Your tray' })).toBeHidden();
});

test('a file is described by its ending and size', () => {
	assert.equal(describeFile({ name: 'notes.docx', size: 41_200 }), 'DOCX, 41 KB');
	assert.equal(describeFile({ name: 'README', size: 12 }), '1 KB');
	assert.equal(describeFile({ name: 'Chapter 5.pdf', size: 2_400_000 }), 'PDF, 2.4 MB');
});
