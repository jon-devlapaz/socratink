import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { alices, answer, atTheDesk, lab, missBoth, net, origin, room, store } from './room-lab-browser.mjs';

// The tutor behind the gate, in a real browser: what the learner writes there is never lost, doubled or hidden.
test('the same words sent again while another tab waits for its reply are not lost', async (t) => {
	const { page, box, said, another } = await atTheDesk(t, 417);
	const other = await another();
	await answer(page, 'The consequences');
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	net.tutorDown = true;
	await answer(other, 'Harm to the patient');
	await expect(other.getByRole('button', { name: 'Try again' })).toBeVisible();
	net.tutorDown = false;
	await answer(page, 'The consequences');
	await expect(page.locator('.pending')).toHaveCount(0);
	assert.deepEqual(await said(), ['The consequences', 'Harm to the patient']);
	// Not stored, so the page says so and the words are back in the box.
	await expect(box).toHaveValue('The consequences');
	await expect(page.locator('.turn.error')).toContainText('Another tab wrote here first');
});

test('two failed messages, tried again in the other order, are stored once each', async (t) => {
	const { page, said, another } = await atTheDesk(t, 418);
	const other = await another();
	net.tutorDown = true;
	await answer(page, 'First');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	await answer(other, 'Second');
	await expect(other.getByRole('button', { name: 'Try again' })).toBeVisible();
	net.tutorDown = false;
	await other.getByRole('button', { name: 'Try again' }).click();
	await expect(other.locator('.pending')).toHaveCount(0);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('.pending')).toHaveCount(0);
	assert.equal((await said()).filter((text) => text === 'First').length, 1);
});

test('a reply lost on the way back is shown by Try again, and the message is stored once', async (t) => {
	const { page, said } = await atTheDesk(t, 420);
	net.lost = true;
	await answer(page, 'The consequences');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	net.lost = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	assert.deepEqual(await said(), ['The consequences']);
});

test('words the tutor has not had outlive a reload, and are gone once it has them', async (t) => {
	const { page, box, said } = await atTheDesk(t, 421);
	const reopen = async () => {
		await page.reload();
		await page.getByRole('button', { name: 'Back to the tutor' }).click();
		await expect(box).toBeVisible();
	};
	await box.fill('Half an explanation');
	await reopen();
	await expect(box).toHaveValue('Half an explanation');
	// Sent, but it never reached the server.
	net.out = true;
	await answer(page, 'The whole explanation');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	net.out = false;
	await reopen();
	await expect(box).toHaveValue('The whole explanation');
	// Sent and stored, but the reply was lost: the words are on the page, so they are not offered again.
	net.lost = true;
	await page.locator('#send').click();
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	net.lost = false;
	await reopen();
	await expect(page.locator('.turn.you')).toHaveText(['The whole explanation']);
	await expect(box).toHaveValue('');
	assert.deepEqual(await said(), ['The whole explanation']);
});

test('unsent words stay in their own session, and a copied tab can finish them its own way', async (t) => {
	const { page, box, said, another } = await atTheDesk(t, 422);
	net.out = true;
	await answer(page, 'Started here');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	net.out = false;
	// Duplicating a tab copies what it keeps.
	const other = await another(await page.evaluate(() => ({ ...sessionStorage })));
	await expect(other.locator('#message')).toHaveValue('Started here');
	await answer(other, 'Started here, finished there');
	await expect(other.locator('.pending')).toHaveCount(0);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('.pending')).toHaveCount(0);
	assert.deepEqual(await said(), ['Started here, finished there', 'Started here']);
	await box.fill('For today only');
	// The next day's miss began a new session.
	const at = ['alice-422', room.mapId, room.roomId];
	const { record, version } = await store.read(...at);
	await store.write(...at, { ...record, tries: [...record.tries, record.tries.at(-1)], teach: { worked: [], turns: [{ who: 'tutor', text: 'A new start.' }] } }, version);
	await page.reload();
	await page.getByRole('button', { name: 'Back to the tutor' }).click();
	await expect(page.locator('#stage')).toContainText('A new start.');
	await expect(box).toHaveValue('');
});

test('a long reply, and a long result, open at their first line', async (t) => {
	const { page } = await atTheDesk(t, 390);
	const top = (locator) => locator.evaluate((node) => node.getBoundingClientRect().top);
	const focusSeen = (on) => on.evaluate(() => {
		const { top: from, height } = document.activeElement.getBoundingClientRect();
		return document.activeElement !== document.body && from > -1 && from + Math.min(height, 40) <= innerHeight;
	});
	net.long = true;
	await answer(page, 'The consequences');
	await expect(page.locator('#stage')).toContainText('Paragraph 8');
	const first = page.locator('#stage p').filter({ hasText: 'Paragraph 0' });
	await expect.poll(() => top(first)).toBeGreaterThanOrEqual(0);
	assert.ok(await top(first) < 300, 'and near the top');
	assert.ok(await focusSeen(page), 'a key press never lands on something below the screen');
	await page.reload();
	await page.getByRole('button', { name: 'Back to the tutor' }).click();
	await expect(first).toBeVisible();
	assert.ok(await top(first) > -1 && await top(first) < 300, 'also when the room is opened again');
	assert.ok(await focusSeen(page));
	const { page: door } = await alices(t, 391);
	for (const words of ['one', 'two']) await answer(door, `${words} `.repeat(400));
	await expect(door.locator('#stage')).toContainText('to work on');
	assert.ok(await top(door.locator('#stage h1')) >= 0, 'the result starts on the screen');
	assert.ok(await focusSeen(door), 'Enter does not leave a result that is still being read');
});

test('the gate follows the text size chosen in Settings', async (t) => {
	const { page } = await atTheDesk(t, 423);
	await page.evaluate((key) => localStorage.setItem(key, 'big'), appConfig.typeSizeStorageKey);
	await page.reload();
	await expect(page.getByRole('button', { name: 'Back to the tutor' })).toBeVisible();
	assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--type-scale').trim()), '1.22');
});

test('Back never brings a page whose words this tab has sent since', async (t) => {
	const { page, box } = await atTheDesk(t, 424);
	await box.fill('Sent from a later page');
	// The browser keeps the page as it was, and a later page of the tab sends the words.
	await page.evaluate(() => {
		dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
		sessionStorage.clear();
		dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
	});
	await page.getByRole('button', { name: 'Back to the tutor' }).click();
	await expect(box).toHaveValue('');
});

test('a room started over in a preview does not bring back words from the session before', async (t) => {
	const { page } = await lab(t, { width: 425, height: 844 });
	const toTheTutor = async () => {
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await missBoth(page);
		await page.getByRole('button', { name: 'Go to the tutor' }).click();
		await expect(page.locator('#message')).toBeVisible();
	};
	await page.goto(`${origin}/room-lab.html`);
	await toTheTutor();
	await page.locator('#message').fill('For the first session');
	await page.locator('#reset').click();
	await toTheTutor();
	await expect(page.locator('#message')).toHaveValue('');
});

test('a learner’s words are out of reach from the moment the tab is left until the page knows she is back', async (t) => {
	const { page, box, session } = await atTheDesk(t, 426);
	await box.fill('Alice private draft');
	await box.evaluate((node) => node.setSelectionRange(6, 13));
	const place = await box.boundingBox();
	// The browser says so when a tab goes behind another one, and when it comes back.
	const turn = (visibilityState) => page.evaluate((state) => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
		document.dispatchEvent(new Event('visibilitychange'));
	}, visibilityState);
	const away = async () => {
		await turn('hidden');
		await expect(box).toBeHidden({ timeout: 1 });
		await turn('visible');
	};
	const cursor = () => box.evaluate((node) => [document.activeElement === node, node.selectionStart, node.selectionEnd]);
	await away();
	await expect(box).toBeVisible();
	assert.deepEqual(await cursor(), [true, 6, 13], 'she goes on where she was');
	// Bob comes back to her tab, and the answer is slow.
	Object.assign(session, { userId: 'bob', slow: 800 });
	await away();
	await page.mouse.click(place.x + 20, place.y + 20);
	await page.keyboard.press('Tab');
	await page.keyboard.press('ControlOrMeta+a');
	assert.deepEqual(await page.evaluate(() => [getSelection().toString().includes('Alice'), document.querySelector('main').contains(document.activeElement)]), [false, false]);
	assert.equal(await page.getByRole('textbox').count(), 0, 'nor is it there for a screen reader');
	await expect(page.locator('#open-mine')).toBeVisible();
	await expect(box).toBeHidden();
	Object.assign(session, { userId: 'alice-426', slow: 0 });
	await away();
	await expect(box).toHaveValue('Alice private draft');
	await expect(box).toBeFocused();
	// A window beside this one was in view all along, so coming back to this one does not make it blink.
	session.slow = 600;
	await page.evaluate(() => { dispatchEvent(new Event('focus')); });
	await expect(box).toBeVisible({ timeout: 1 });
	await expect(box).toBeEditable();
	// A long reply that lands meanwhile is read from its start, with the focus on it.
	session.slow = 0;
	net.long = true;
	await page.locator('#send').click();
	await turn('hidden');
	await expect(page.locator('.pending')).toHaveCount(0);
	await turn('visible');
	await expect(page.locator('#active-turn')).toBeFocused();
});
