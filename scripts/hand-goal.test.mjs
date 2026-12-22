import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp } from './home-browser.mjs';
import { openApp as openMap } from './map-browser.mjs';

// The page's goals written by hand over the empty writing field (hand-goal.tsx), in a real browser. Failure cases: a goal
// shown twice, in type and by hand; the learner's own words under a goal; an old goal left when the next one comes; a goal
// lost because the pen can't write it or never came; handwriting running into Send.

const offered = ['Explain which way water moves', 'Know why a cell doesn’t burst', 'Decide when salt water harms a cell'];
const page5 = { name: 'Chapter 5.txt', mimeType: 'text/plain', buffer: Buffer.from('Osmosis moves water. It crosses a membrane.') };

/** Home with a page in the tray. Its goals come once the pen is there, as they do when a model reads the page, unless `pen` is false. */
async function withGoals(t, { goals = offered, before, pen = true, ...options } = {}) {
	const app = await openApp(t, { fresh: true, motion: true, goals: async () => {
		if (pen) await app.page.waitForFunction(() => [...document.fonts].some((font) => /Caveat Tegaki/.test(font.family) && font.status === 'loaded'));
		return { json: { goals } };
	}, ...options });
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
/** How light the ink is, 0 to 255, where it is solid. */
const lightness = (canvas) => canvas.evaluate((canvas) => {
	const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
	let sum = 0, solid = 0;
	for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 250) { sum += data[i]; solid++; }
	return solid ? sum / solid : -1;
});
/** Counts the frames a page asks for. */
const countFrames = (page) => page.evaluate(() => {
	window.penFrames = 0;
	const ask = window.requestAnimationFrame;
	window.requestAnimationFrame = (step) => { window.penFrames++; return ask.call(window, step); };
});
const resting = (page) => expect.poll(async () => {
	const before = await page.evaluate(() => window.penFrames);
	await page.waitForTimeout(500);
	return await page.evaluate(() => window.penFrames) - before;
}, 'no more frames are asked for').toBeLessThan(3);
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

test('the box says which goal this is, and its key and Tab lead through them', async (t) => {
	const page = await withGoals(t);
	const field = page.locator('#message');
	await expect(next(page)).toHaveText(/^1 of 3/);
	const { width, height } = await next(page).boundingBox();
	assert.ok(width >= 44 && height >= 44);
	// Tab is named only where it works: from inside the field, up to the last goal.
	const hint = next(page).locator('kbd');
	await expect(hint).toBeHidden();
	await field.focus();
	await expect(hint).toBeVisible();
	await next(page).click();
	await expect(next(page)).toHaveText(/^2 of 3/);
	await expect(field).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(next(page)).toHaveText(/^3 of 3/);
	await expect(hint).toBeHidden();
	await page.keyboard.press('Tab');
	await expect(next(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(next(page)).toHaveText(/^1 of 3/);
	await field.fill('Why?');
	await expect(next(page)).toBeHidden();
	await field.fill('');
	await expect(next(page)).toBeVisible();
});

test('one goal has no next, and the words typed on Home are in the hand the goals are', async (t) => {
	const page = await withGoals(t, { goals: [offered[0]] });
	const field = page.locator('#message');
	await expect(written(page)).toHaveText(offered[0]);
	await expect(next(page)).toHaveCount(0);
	const line = () => field.evaluate((input) => getComputedStyle(input).fontFamily);
	assert.match(await line(), /^"?Caveat Hand/);
	assert.ok(await page.evaluate(() => document.fonts.check('16px "Caveat Hand"')));
	const before = await field.boundingBox();
	await field.focus();
	await page.keyboard.press('ArrowRight');
	await expect(field).toHaveValue(offered[0]);
	assert.deepEqual(await field.boundingBox(), before);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('.turn.you')).toContainText(offered[0]);
	assert.doesNotMatch(await line(), /Caveat/);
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

for (const [what, stop] of [['never comes', () => {}], ['can’t be fetched', (route) => route.abort()]]) test(`a goal is there in type as soon as Send can take it when the pen ${what}`, async (t) => {
	const page = await withGoals(t, { pen: false, before: async (page) => {
		await page.route(/\/(caveat|bundle|core)-[^/]*$/, stop);
		// What the learner could see in the frame that Send first takes a goal, and again on the next goal.
		await page.evaluate(() => {
			window.seen = [];
			let last;
			const look = () => {
				const input = document.querySelector('#message');
				const send = document.querySelector('.composer-send button[type=submit]');
				if (input && send && !send.disabled && input.placeholder !== last) {
					last = input.placeholder;
					window.seen.push([last, !/, 0\)$|^transparent$/.test(getComputedStyle(input, '::placeholder').color)]);
				}
				requestAnimationFrame(look);
			};
			look();
		});
	} });
	await expect(page.locator('#message')).toHaveAttribute('placeholder', offered[0]);
	await expect.poll(() => page.evaluate(() => window.seen.length)).toBe(1);
	await next(page).click();
	await expect.poll(() => page.evaluate(() => window.seen)).toEqual([[offered[0], true], [offered[1], true]]);
	await expect(hand(page)).toBeEmpty();
});

test('the pen rests once a goal is written, and the goal stays', async (t) => {
	const page = await withGoals(t, { before: countFrames });
	await expect(written(page)).toHaveText(offered[0]);
	for (const goal of [offered[0], offered[2]]) {
		if (goal === offered[2]) { await next(page).click(); await next(page).click(); }
		const ink = await dry(page);
		await resting(page);
		assert.equal(await inked(page), ink);
		await page.setViewportSize({ width: 360, height: 700 });
		await expect.poll(() => inked(page)).toBeGreaterThan(0);
	}
});

test('a written goal takes the ink of the page when it turns dark or light, and the pen still rests', async (t) => {
	const page = await withGoals(t, { before: countFrames });
	await dry(page);
	const ink = () => lightness(written(page));
	assert.ok(await ink() < 100);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect.poll(ink).toBeGreaterThan(140);
	await page.emulateMedia({ colorScheme: 'light' });
	await expect.poll(ink).toBeLessThan(100);
	for (const [name, dark] of [['Dark', true], ['Light', false]]) {
		await page.locator('#settings-trigger').click();
		await page.getByRole('radio', { name }).click();
		await page.keyboard.press('Escape');
		await expect(hand(page)).toBeVisible();
		await expect.poll(async () => await ink() > 140).toBe(dark);
	}
	await resting(page);
});

test('the journal’s handwritten mark rests too, and takes the ink of the page', async (t) => {
	const { page } = await openMap(t);
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.route('**/journal', (route) => route.fulfill({ json: { journal: { title: 'Recursion', other: [],
		rooms: [{ id: 'base-case', title: 'Base case', due: false, goal: false, entries: [{ submissionId: '1', words: 'It stops the calls.', question: 'What stops it?', note: { mark: 'own' } }] }] } } }));
	await countFrames(page);
	await page.locator('#menu-trigger').click();
	await page.locator('#journal-trigger').click();
	const mark = page.locator('.hand-note-pen canvas');
	await expect(mark).toHaveCount(1);
	await resting(page);
	const light = await lightness(mark);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect.poll(() => lightness(mark)).toBeGreaterThan(light + 30);
});

test('with Reduce Motion a goal is there at once, written', async (t) => {
	const page = await withGoals(t, { before: (page) => page.emulateMedia({ reducedMotion: 'reduce' }) });
	await expect(written(page)).toHaveText(offered[0]);
	// The first ink there is, a frame after its canvas, is all of it.
	const first = await (await page.waitForFunction(() => {
		const canvas = document.querySelector('.hand-goal canvas');
		return canvas?.width && canvas.height && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.filter((value, i) => i % 4 === 3 && value).length;
	})).jsonValue();
	await page.waitForTimeout(500);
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

test('taking a goal up leaves every word on its line', async (t) => {
	const goals = ['Describe the three ways a university can redesign its assessments, and what each one costs', 'Plan study sessions that use spacing, and explain why struggling helps', 'Design an assessment that shows a student’s own thinking', 'Tell apart “old” learning — blocking new and new learning blocking old', 'Explain why a great essay no longer proves what a student knows', 'Know when AI should be allowed in an assessment, and when it shouldn’t'];
	const page = await withGoals(t, { goals });
	await page.evaluate(() => {
		/** The words of an element, line by line, as the browser broke them. */
		window.linesOf = (element) => {
			const lines = [];
			let top = -Infinity;
			const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			for (let node = walk.nextNode(); node; node = walk.nextNode()) for (let i = 0; i < node.length; i++) {
				const range = document.createRange();
				range.setStart(node, i);
				range.setEnd(node, i + 1);
				const box = range.getClientRects()[0];
				if (!box?.width) continue;
				if (box.top > top + 10) { lines.push(''); top = box.top; }
				lines[lines.length - 1] += node.data[i];
			}
			return lines.map((line) => line.trim());
		};
		/** The field's words in a plain element that is set as the field is: a field doesn't tell where its lines break. */
		window.fieldLines = () => {
			const input = document.querySelector('#message');
			const set = getComputedStyle(input);
			const twin = document.body.appendChild(document.createElement('div'));
			for (const name of ['font-family', 'font-size', 'line-height', 'font-feature-settings', 'letter-spacing', 'word-spacing', 'text-rendering', 'text-wrap']) twin.style.setProperty(name, set.getPropertyValue(name));
			Object.assign(twin.style, { position: 'fixed', whiteSpace: 'pre-wrap', width: `${input.clientWidth - parseFloat(set.paddingLeft) - parseFloat(set.paddingRight)}px` });
			twin.textContent = input.placeholder;
			const lines = window.linesOf(twin);
			twin.remove();
			return lines.map((line) => line.replace('’', '\'').replace(/[“”]/g, '"').replace('—', '-'));
		};
	});
	for (const goal of goals) {
		await expect(written(page)).toHaveText(goal.replace('’', '\'').replace(/[“”]/g, '"').replace('—', '-'));
		for (const width of [320, 336, 345, 375, 390, 420]) {
			await page.setViewportSize({ width, height: 800 });
			await expect.poll(() => page.evaluate(() => JSON.stringify(window.linesOf(document.querySelector('.hand-goal'))) === JSON.stringify(window.fieldLines())), `${goal} at ${width}px`).toBe(true);
		}
		await next(page).click();
	}
});

for (const width of [320, 390]) test(`Send stays inside the box at ${width}px as the text grows to twice its size, before, in and after writing`, async (t) => {
	const page = await withGoals(t, { goals: [...offered, 'Say it'], viewport: { width, height: 568 } });
	const field = page.locator('#message');
	await expect(next(page)).toBeVisible();
	/** Whether Send ends inside the box, and whether a press at either edge of it reaches it. */
	const send = () => page.evaluate(() => {
		const key = document.querySelector('.composer-send button[type=submit]');
		// With text this large the page scrolls to it, up and down only.
		document.querySelector('.conversation-layout').scrollLeft = 0;
		key.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
		const { left, right, top, height } = key.getBoundingClientRect();
		const reached = (x) => key.contains(document.elementFromPoint(x, top + height / 2));
		return [document.querySelector('#chat').getBoundingClientRect().right - right >= 8, reached(left + 4), reached(right - 4)];
	});
	const fits = (when) => expect.poll(send, when).toEqual([true, true, true]);
	for (const size of [100, 125, 150, 175, 200]) {
		await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; }, size);
		await fits(`${size}%`);
		const { width: across, height } = await next(page).boundingBox();
		assert.ok(across >= 44 && height >= 44, `the way to the next goal can be pressed at ${size}%`);
		await field.focus();
		await fits(`${size}%, in the field`);
		await field.fill('Why does water move? '.repeat(20));
		await fits(`${size}%, a long paste`);
		await field.fill('');
		await field.blur();
	}
	await expect(page.getByRole('button', { name: '1 of 4, another goal' })).toBeVisible();
});
