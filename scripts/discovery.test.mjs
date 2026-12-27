import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { cardMarks, expect, home, homeHeading, openApp, openTopic, recursion, watchHome } from './home-browser.mjs';

// The discovery start in a real browser, with the server's routes scripted. Failure cases: the library
// shows while curated maps are off, or hides the composer; Send works on an empty answer; typed text
// carries into the next question; fog stays on an answered room; a failed grade stops the learner or
// reads as wrong; "Start with" opens no room, or sends words in the learner's name instead of opening on
// the room (founder, 2026-12-06: "it just puts a prompt in the box"); Home stays blank when the
// library hangs or the session fails; words typed during the hold land on the next question; focus
// leaves the result headline when grades land; Back drops the learner's answers; the Start with button
// is below the fold on a phone; long answers push the third writing field off a phone screen; a first
// visit shows the plain Home and then swaps the whole page for the library.
// The fast check runs three stages at once, and each step here loads a page from Vite.

test('with curated maps off, Home is the plain composer', async (t) => {
	const { page } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	await expect(page.getByRole('list', { name: 'Ways to start' })).toBeVisible();
	assert.equal(await page.locator('.discovery').count(), 0);
	assert.equal(await page.locator('#message').getAttribute('placeholder'), 'e.g. recursion, or why tides happen');
});

test('a map sent from another page opens Home on it, once, so placement is the way in', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1440, height: 900 } });
	// Home clears the key when it mounts, so let the first Home mount before the key is set.
	await expect(homeHeading(page)).toBeVisible();
	await page.evaluate((key) => localStorage.setItem(key, 'ai-agents'), appConfig.homeCardOpenStorageKey);
	await page.reload();
	const heading = page.getByRole('heading', { level: 1, name: 'What turns a language model into an agent that can do real work?' });
	await expect(heading).toBeVisible();
	await expect(heading).toBeFocused();
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	assert.equal(await page.evaluate((key) => localStorage.getItem(key), appConfig.homeCardOpenStorageKey), null, 'the map opens once');
	await page.reload();
	await expect(homeHeading(page)).toBeVisible();
	// A map gone from the library opens Home as it is.
	await page.evaluate((key) => localStorage.setItem(key, 'a-map-no-longer-in-the-library'), appConfig.homeCardOpenStorageKey);
	await page.reload();
	await expect(homeHeading(page)).toBeVisible();
	// On a phone Home can mount before the page shows it; the heading still takes focus once it shows.
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate((key) => localStorage.setItem(key, 'ai-agents'), appConfig.homeCardOpenStorageKey);
	await page.reload();
	await expect(heading).toBeFocused();
});

test('the preview shows the map, and placement asks three questions on the card, marking each as it lands', async (t) => {
	const marks = { 'base-case': 'solid', 'recursive-step': 'partly' };
	const { page, posts } = await openApp(t, { linkAfterMs: 400,
		grade: (body) => body.roomId === 'call-stack' ? { status: 500, json: {} } : { json: { mark: marks[body.roomId] } } });
	await openTopic(page, /How can a function solve a problem/);
	await expect(page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' })).toBeFocused();
	await expect(page.getByText('Seven rooms. By the end you can write and trace recursive functions.')).toBeVisible();
	assert.equal(await page.getByRole('list', { name: 'The Recursion map' }).getByRole('listitem').count(), 7);
	// Goal on top and the first room at the foot, the way the rail and the map page draw it.
	assert.deepEqual(await page.locator('.discovery-room-title').allTextContents(), recursion.map.rooms.map((room) => room.title).reverse());
	await expect(page.locator('.discovery-trail > li').first().locator('.discovery-mark')).toHaveAttribute('data-goal', 'true');
	// Read top down, the goal comes first, so the goal row says so to a screen reader, and the foot row,
	// the room "Start at the beginning" opens, says "Start here" (prod walk at phone width, 2026-12-19).
	await expect(page.locator('.discovery-trail > li').first()).toContainText('Goal:');
	await expect(page.locator('.discovery-trail .discovery-here')).toHaveCount(1);
	await expect(page.locator('.discovery-trail > li').last().locator('.discovery-here')).toHaveText('Start here');
	await expect(page.getByText('Follows Harvard CS50x, Week 3: Algorithms')).toBeVisible();
	await expect(page.locator('.dock')).toBeHidden();
	await expect(page.getByText('Three short questions. A guess is a fine answer.')).toBeVisible();

	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	const send = page.getByRole('button', { name: 'Send answer' });
	await expect(answer).toBeFocused();
	assert.equal(await answer.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	assert.equal(await answer.getAttribute('maxlength'), '1000');
	// The map's question stays in view as a quiet headline.
	const context = page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' });
	await expect(context).toBeVisible();
	assert.equal(await context.evaluate((heading) => getComputedStyle(heading).fontSize), '18px');
	await expect(page.getByText(/What must it check first/)).toBeVisible();
	assert.deepEqual(await cardMarks(page), ['here', 'open', 'open']);
	// The question is asked on its card with no room named, for sighted and screen-reader learners alike:
	// "Base case" beside this question would give the answer away.
	assert.equal(await page.locator('.discovery-trail').count(), 0, 'placement shows no map rows');
	assert.equal(await page.getByText('Base case').count(), 0, 'no room name hints at the answer');
	await expect(send).toBeDisabled();
	await answer.fill('   ');
	await expect(send).toBeDisabled();
	assert.deepEqual(posts, [], 'nothing is sent before the learner answers');

	await answer.fill('It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.');
	await send.click();
	// During the hold the answered question stays, dimmed, and the field takes no words: none land on the next question.
	await expect(page.locator('.discovery-question')).toHaveAttribute('data-checking', 'true');
	await expect(answer).toBeFocused();
	await page.keyboard.type('late words');
	await expect(answer).toHaveValue('It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.');
	// Once the grade lands, the card says it in words and names the room, now that it is answered.
	await expect(page.locator('.discovery-checking')).toHaveText('Base case: looks solid.');
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.locator('.discovery-question')).not.toHaveAttribute('data-checking');
	await expect(answer).toHaveValue('');
	await expect(answer).toBeEditable();
	assert.deepEqual(await cardMarks(page), ['solid', 'here', 'open']);
	assert.equal(await page.getByText('Recursive step').count(), 0, 'the next room is not named');
	await expect(answer).toBeFocused();

	await answer.fill('5! is 5 times 4!, and 4! is the smaller problem.');
	await answer.press('Control+Enter');
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();

	// The third answer goes straight to the result: no screen stands between placement and Start with.
	// The third grade failed: that room is not checked, and the learner still gets a result.
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case looks solid. Recursive step is partly there.');
	assert.deepEqual(posts.map(({ id, action, body }) => ({ id, action, body })), [
		{ id: home, action: 'placement', body: { roomId: 'base-case', answer: 'It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.' } },
		{ id: home, action: 'placement', body: { roomId: 'recursive-step', answer: '5! is 5 times 4!, and 4! is the smaller problem.' } },
		{ id: home, action: 'placement', body: { roomId: 'call-stack', dontKnow: true } }]);
	assert.deepEqual(await page.locator('.discovery-mark').evaluateAll((all) => all.map((mark) => mark.dataset.mark ?? '')),
		['', '', '', '', 'unchecked', 'partly', 'solid']);
	await expect(page.getByText('Not checked', { exact: true })).toBeVisible();
	// One line splits the rooms the learner answered, at the foot, from the rest above them.
	await expect(page.locator('.discovery-divider')).toHaveText('You answered');
	await expect(page.locator('.discovery-trail > li', { has: page.locator('.discovery-divider') })).toContainText('Call stack');
	// The rooms are one radio group, and the suggested room is the checked one.
	const rooms = page.getByRole('group', { name: 'Where to begin' }).getByRole('radio');
	assert.equal(await rooms.count(), 7);
	const suggested = page.getByRole('radio', { name: /^Recursive step/ });
	await expect(suggested).toBeChecked();
	await expect(page.locator('.discovery-pick', { has: suggested })).toContainText('Start here');
	// The room to start in is drawn in the here colour, as the map draws the room the learner is in (Jon 2026-12-14):
	// its name, "Start here" and the Start with key's ink. Other rooms keep theirs.
	const token = (name) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), name);
	const paintOf = (name) => page.evaluate((name) => {
		const probe = document.body.appendChild(document.createElement('i'));
		probe.style.color = `var(${name})`;
		const colour = getComputedStyle(probe).color;
		probe.remove();
		return colour;
	}, name);
	const here = await token('--here');
	assert.ok(here, 'the page has a here colour (--here)');
	const painted = await paintOf('--here');
	const titleOf = (name) => page.locator('.discovery-pick', { has: page.getByRole('radio', { name }) }).locator('.discovery-room-title');
	await expect(titleOf(/^Recursive step/)).toHaveCSS('color', painted);
	await expect(page.locator('.discovery-pick', { has: suggested }).locator('.discovery-here')).toHaveCSS('color', painted);
	await expect(titleOf(/^Base case/)).not.toHaveCSS('color', painted);
	// The goal is drawn in oxblood, like the pin a map puts where you are going: its square and its name.
	assert.ok(await token('--goal'), 'the page has a goal colour (--goal)');
	const goal = await paintOf('--goal');
	const goalRow = page.locator('.discovery-room', { has: page.locator('.discovery-mark[data-goal]') });
	await expect(goalRow.locator('.discovery-mark')).toHaveCSS('border-top-color', goal);
	await expect(goalRow.locator('.discovery-room-title')).toHaveCSS('color', goal);
	assert.equal(await page.locator('.discovery-result .ink-key-body').evaluate((body) => getComputedStyle(body).getPropertyValue('--ink').trim()), here);
	// The ink key is one flat face of ink, as every forward key (Jon 2026-12-15, "A: Solid ink, flat"): no sheet under
	// it, no paper gap around it, no ring inside it, and a press moves it 1px.
	assert.deepEqual(await page.locator('.discovery-result .ink-key').evaluate((key) => ({
		sheet: getComputedStyle(key, '::before').content,
		gap: getComputedStyle(key, '::after').content,
		ring: getComputedStyle(key.querySelector('.ink-key-body'), '::after').content,
		travel: getComputedStyle(key).getPropertyValue('--key-travel').trim(),
	})), { sheet: 'none', gap: 'none', ring: 'none', travel: '1px' });
	for (const row of await page.locator('.discovery-pick').all()) assert.ok((await row.boundingBox()).height >= 44);
	for (const radio of await rooms.all()) assert.ok((await radio.boundingBox()).height >= 44, 'the whole row takes the tap');
	// On a phone the way on is in view with no scrolling.
	const beginBox = await page.getByRole('button', { name: 'Start with Recursive step' }).boundingBox();
	assert.equal(await page.locator('.conversation-layout').evaluate((layout) => layout.scrollTop), 0);
	assert.ok(beginBox.y + beginBox.height <= 844, `the Start with button ends at ${beginBox.y + beginBox.height}px of 844px`);

	await page.getByRole('radio', { name: /^Merge sort/ }).check();
	await expect(suggested).not.toBeChecked();
	await expect(page.getByRole('button', { name: 'Start with Merge sort' })).toBeVisible();
	await expect(titleOf(/^Merge sort/)).toHaveCSS('color', painted);
	await expect(titleOf(/^Recursive step/)).not.toHaveCSS('color', painted);
	await suggested.check();
	await page.getByRole('button', { name: 'Start with Recursive step' }).click();
	// The ink key stays focusable while it opens, and marks itself busy so a second press does nothing.
	const openingKey = page.getByRole('button', { name: /^Start with Recursive step/ });
	await expect(openingKey).toHaveAttribute('aria-disabled', 'true');
	await expect(openingKey).toHaveAttribute('aria-busy', 'true');
	// The room opens through the practice link, on the room itself: nothing is sent in the learner's name.
	const opening = page.getByRole('region', { name: 'Room: Recursive step' });
	await expect(opening).toBeVisible();
	await expect(opening).toContainText('By the end you can shrink a problem into a smaller case of the same problem.');
	await expect(opening).toContainText('“5! is 5 times 4!, and 4! is the smaller problem.”');
	await expect(opening).toContainText(recursion.lessons.get('recursive-step'));
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('recursive-step')[1].prompt);
	await expect(page.locator('.discovery')).toBeHidden();
	const [save, link] = posts.slice(3);
	assert.deepEqual({ id: save.id, action: save.action, body: save.body }, { id: home, action: 'placement', body: {} });
	assert.deepEqual({ action: link.action, body: link.body }, { action: 'map/link', body: { from: home, roomId: 'recursive-step' } });
	assert.equal(posts.length, 5, 'no message is sent for the learner');
	await expect(page.locator('#message')).toHaveValue('');
	await expect(page.locator('#message')).toHaveAttribute('placeholder', 'Your answer');
	assert.equal(await page.locator('.turn.you, .history-turn.you').count(), 0, 'no line in the learner\'s name');
	// A reload opens on the same room, still with nothing said; so does a browser without this one's
	// mark, since the server holds the opening.
	await page.reload();
	await expect(page.locator('#room-opening-question')).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('');
	await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('socratink-room-start:')) localStorage.removeItem(key); });
	await page.reload();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('recursive-step')[1].prompt);
	await expect(page.locator('.discovery')).toBeHidden();
	assert.equal(posts.length, 5);
	// Typing keeps the question in view above a phone keyboard (a 390 x 480 viewport stands in for it).
	await page.setViewportSize({ width: 390, height: 480 });
	await page.locator('#message').focus();
	await expect(page.locator('#room-opening-question')).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeInViewport({ ratio: 1 });
	await page.setViewportSize({ width: 390, height: 844 });
	// The learner's first message is their own answer, and the opening becomes the first earlier step.
	await page.locator('#message').fill('Reverse the rest, then put the first letter at the end.');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('#active-turn')).toContainText('Reverse the rest, then put the first letter at the end.');
	assert.equal(posts.at(-1).id, link.id, 'the answer goes to the linked conversation');
	assert.equal(posts.at(-1).body.body, 'Reverse the rest, then put the first letter at the end.');
	// Until the tutor's first reply lands, the question stays where it was.
	await expect(page.locator('#room-opening-question')).toBeVisible();
});

test('a room the learner did not know opens saying so; a question that does not load can be asked for again', async (t) => {
	const { page, posts } = await openApp(t, { openingFails: 1, grade: () => ({ json: { mark: 'new' } }) });
	await openTopic(page, /How can a function solve a problem/);
	// One optional line on the preview, before any teaching: where the learner will use this map goes with the link,
	// so every room's tutor reads it from the first turn (PEDAGOGY.md rule 7).
	const use = page.getByRole('textbox', { name: 'Where will you use this?' });
	await expect(use).toHaveAccessibleDescription('Optional. Socratink sets its examples there.');
	assert.equal(await use.getAttribute('maxlength'), '200');
	assert.equal(await use.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	await use.fill('  Pricing at my bakery ');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	for (let n = 0; n < 3; n += 1) await page.getByRole('button', { name: 'I don’t know yet' }).click();
	assert.equal(await page.getByText('Where will you use this?').count(), 0, 'placement goes straight to the result');
	await page.getByRole('button', { name: 'Start with Base case' }).click();
	const opening = page.getByRole('region', { name: 'Room: Base case' });
	await expect(opening).toBeVisible();
	assert.deepEqual(posts.find((post) => post.action === 'map/link').body, { from: home, roomId: 'base-case', use: 'Pricing at my bakery' });
	await expect(opening).toContainText('You said you did not know this yet.');
	await expect(page.getByRole('alert')).toContainText('The question did not load.');
	// Without the question on screen nothing is sent: the tutor is told the learner saw it.
	await page.locator('#message').fill('No idea.');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	assert.equal(posts.filter((post) => post.action === '').length, 0);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('base-case')[1].prompt);
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('"Start at the beginning" opens the first room at once: two presses from the card to its question', async (t) => {
	const { page, posts } = await openApp(t, { linkAfterMs: 400 });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('textbox', { name: 'Where will you use this?' }).fill('A coding interview');
	const start = page.getByRole('button', { name: 'Start at the beginning' });
	await start.click();
	// While the room opens the press says so.
	await expect(page.getByRole('button', { name: 'Opening…', exact: true })).toHaveAttribute('aria-busy', 'true');
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('base-case')[1].prompt);
	assert.equal(await page.getByRole('heading', { level: 1, name: 'Start at the beginning.' }).count(), 0, 'no result screen on the way');
	assert.deepEqual(posts.map(({ id, action, body }) => ({ id, action, body })), [
		{ id: home, action: 'placement', body: {} },
		{ id: posts[1].id, action: 'map/link', body: { from: home, roomId: 'base-case', use: 'A coding interview' } }]);
	await expect(page.locator('#message')).toHaveValue('');
});

test('on a phone "Start here" is on the screen and opens the first room, and says so there when it does not', async (t) => {
	const { page, context } = await openApp(t, { viewport: { width: 390, height: 664 } });
	await openTopic(page, /How can a function solve a problem/);
	const start = page.getByRole('button', { name: 'Start here' });
	await expect(start).toBeInViewport({ ratio: 1 });
	assert.ok((await start.boundingBox()).height >= 44);
	let fail = true;
	await context.route('**/*', (route, request) => fail && request.method() === 'POST' && request.url().includes('/map/link')
		? route.fulfill({ status: 500, json: {} }) : route.fallback());
	await start.click();
	await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
	fail = false;
	await start.click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
});

test('a room still opening is called off when the learner goes another way, and what they write meanwhile stays', async (t) => {
	for (const key of ['Start here', 'Start at the beginning']) {
		const { page, context } = await openApp(t, { viewport: { width: 390, height: 664 } });
		await openTopic(page, /How can a function solve a problem/);
		const waiting = [];
		await context.route('**/*', async (route, request) => {
			if (request.method() !== 'POST' || !request.url().includes('/map/link')) return route.fallback();
			await new Promise((resolve) => { waiting.push(resolve); });
			return route.fallback();
		});
		const answered = () => page.waitForResponse((response) => response.url().includes('/map/link'));
		const here = page.url();
		await page.getByRole('button', { name: key }).click();
		await expect.poll(() => waiting.length).toBe(1);
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at zero.');
		const first = answered();
		waiting[0]();
		await first;
		await page.waitForTimeout(300);
		await expect(page.getByRole('textbox', { name: 'Your answer' })).toHaveValue('It stops at zero.');
		await page.getByRole('button', { name: 'Back' }).click();
		await page.getByRole('button', { name: key }).click();
		await expect.poll(() => waiting.length).toBe(2);
		await page.goBack();
		const second = answered();
		waiting[1]();
		await second;
		await page.waitForTimeout(300);
		await expect(page.getByRole('region', { name: 'Room: Base case' })).toHaveCount(0);
		assert.equal(page.url(), here);
	}
});

test('opening another page from the menu calls off a room that is still opening', async (t) => {
	const { page, context } = await openApp(t, { viewport: { width: 390, height: 664 } });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at zero.');
	await page.getByRole('button', { name: 'Back' }).click();
	const waiting = [];
	await context.route('**/*', async (route, request) => {
		if (request.method() !== 'POST' || !request.url().includes('/map/link')) return route.fallback();
		const fail = await new Promise((resolve) => { waiting.push(resolve); });
		return fail ? route.abort() : route.fallback();
	});
	const here = page.url();
	const start = page.getByRole('button', { name: 'Start here' });
	const history = page.locator('#history-dialog');
	for (const fail of [false, true]) {
		await start.click();
		await expect.poll(() => waiting.length).toBe(1);
		await page.locator('#menu-trigger').click();
		await page.locator('#history-trigger').click();
		await expect(history).toBeVisible();
		const ended = page.waitForEvent(fail ? 'requestfailed' : 'requestfinished', (request) => request.url().includes('/map/link'));
		waiting.pop()(fail);
		await ended;
		await page.waitForTimeout(300);
		await expect(history).toBeVisible();
		assert.equal(page.url(), here);
		await page.keyboard.press('Escape');
		await expect(history).toBeHidden();
		await expect(start).toBeEnabled();
		await expect(page.getByRole('alert')).toHaveCount(0);
	}
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(page.getByRole('textbox', { name: 'Your answer' })).toHaveValue('It stops at zero.');
	await page.getByRole('button', { name: 'Back' }).click();
	await start.click();
	await expect.poll(() => waiting.length).toBe(1);
	waiting.pop()(false);
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
});

// Simulated learner, 1280x720 laptop, 2026-12-26: the Start with key was under the map, below the fold, with no sign of more.
test('after placement the key to start is on the screen at every size, right after the reason for that room', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 390, height: 664 }, grade: (body) => ({ json: { mark: body.roomId === 'base-case' ? 'solid' : 'partly' } }) });
	const textSize = (size) => page.evaluate((next) => { document.documentElement.dataset.typeSize = next; }, size);
	await textSize('big');
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	for (const said of ['It must check for the smallest case, n == 0, and stop there. Without that the calls never end.', '5! is 5 times 4!, the smaller problem.', 'It prints 3, then 2, then 1, and goes back up the same way.']) {
		await answer.fill(said);
		await answer.press('Control+Enter');
	}
	const key = page.locator('.discovery-result .ink-key');
	await expect(key).toContainText('Start with Recursive step');
	const away = [];
	const look = async (when, hidden = 0) => {
		const [top, bottom, from, to] = await key.evaluate((button) => [button, button.closest('.conversation-layout')].map((each) => each.getBoundingClientRect()).flatMap((box) => [Math.round(box.top), Math.round(box.bottom)]));
		if (top < from - hidden || bottom > to + hidden) away.push(`${when}: the key is at ${top} to ${bottom}px, the screen shows ${from} to ${to}px`);
	};
	await look('on landing');
	for (const [width, height] of [[390, 664], [390, 844], [1280, 720], [1280, 800]]) for (const size of ['medium', 'big']) {
		await page.setViewportSize({ width, height });
		await textSize(size);
		await page.locator('.conversation-layout').evaluate((layout) => layout.scrollTo({ top: 0, behavior: 'instant' }));
		await look(`${width}x${height}, ${size} text`);
		// Down at the foot of the rooms, a learner who picks another one still sees the key that opens it: at least half of its 44px.
		await page.getByRole('radio', { name: /^Base case/ }).check();
		await expect(key).toContainText('Start with Base case');
		await look(`${width}x${height}, ${size} text, another room picked`, 22);
		await page.getByRole('radio', { name: /^Recursive step/ }).check();
	}
	assert.deepEqual(away, []);
	// The heading, its reason, the key, then the other rooms: the same order to read and to Tab through.
	await expect(page.locator('.discovery-lede + .discovery-actions')).toContainText('Start with Recursive step');
	await page.getByRole('heading', { level: 1 }).focus();
	for (const next of [key, page.getByRole('radio', { name: /^Recursive step/ })]) { await page.keyboard.press('Tab'); await expect(next).toBeFocused(); }
});

test('the result page\'s start key is ready again after another page called it off', async (t) => {
	const { page, context } = await openApp(t, { grade: () => ({ json: { mark: 'new' } }) });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	for (let n = 0; n < 3; n += 1) await page.getByRole('button', { name: 'I don’t know yet' }).click();
	const waiting = [];
	await context.route('**/map/link', async (route) => {
		await new Promise((resolve) => { waiting.push(resolve); });
		return route.fallback();
	});
	const start = page.getByRole('button', { name: /^Start with Base case/ });
	await start.click();
	await expect.poll(() => waiting.length).toBe(1);
	await page.locator('#menu-trigger').click();
	await page.locator('#history-trigger').click();
	await page.keyboard.press('Escape');
	await expect(start).toHaveAttribute('data-state', 'idle');
	const late = page.waitForResponse((response) => response.url().endsWith('/map/link'));
	waiting[0]();
	await late;
	await page.waitForTimeout(300);
	await expect(start).toHaveAttribute('data-state', 'idle');
	await start.click();
	await expect.poll(() => waiting.length).toBe(2);
	waiting[1]();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
});

for (const fails of [false, true]) {
	test(`picking another room on the result page calls off the one still opening (late ${fails ? 'failure' : 'success'})`, async (t) => {
		const { page, context } = await openApp(t, { grade: () => ({ json: { mark: 'new' } }) });
		await openTopic(page, /How can a function solve a problem/);
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		for (let n = 0; n < 3; n += 1) await page.getByRole('button', { name: 'I don’t know yet' }).click();
		let release;
		await context.route('**/map/link', async (route) => {
			if (await new Promise((resolve) => { release = resolve; })) return route.abort();
			return route.fallback();
		}, { times: 1 });
		const start = page.locator('.discovery-actions .ink-key');
		await start.click();
		await expect.poll(() => Boolean(release)).toBe(true);
		const other = page.getByRole('radio').first();
		await other.focus();
		await page.keyboard.press('Space');
		await expect(other).toBeChecked();
		await expect(start).toHaveAttribute('data-state', 'idle');
		const ended = page.waitForEvent(fails ? 'requestfailed' : 'requestfinished', (request) => request.url().endsWith('/map/link'));
		release(fails);
		await ended;
		await page.waitForTimeout(300);
		await expect(page.getByRole('region', { name: /^Room: / })).toHaveCount(0);
		await expect(page.getByRole('alert')).toHaveCount(0);
		await start.click();
		await expect(page.getByRole('region', { name: `Room: ${recursion.map.rooms.at(-1).title}` })).toBeVisible();
	});
}

test('the keyboard can see it is on "Start here"', async (t) => {
	const { page } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	const title = page.locator('.discovery-trail > li').last().locator('.discovery-room-title');
	await expect(title).toHaveCSS('text-decoration-line', 'none');
	const start = page.getByRole('button', { name: 'Start here' });
	for (let tabs = 0; tabs < 6 && !await start.evaluate((key) => key === document.activeElement); tabs += 1) await page.keyboard.press('Tab');
	await expect(start).toBeFocused();
	await expect(title).toHaveCSS('text-decoration-line', 'underline');
});

test('"Start at the beginning" keeps an answer the learner already gave to the first room', async (t) => {
	const { page } = await openApp(t, { grade: () => ({ json: { mark: 'solid' } }) });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at n == 0.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toContainText('“It stops at n == 0.”');
});

test('a "Start at the beginning" that does not open says so, and a second press tries again', async (t) => {
	const { page, context } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	let fail = true;
	await context.route('**/*', (route, request) => fail && request.method() === 'POST' && request.url().includes('/map/link')
		? route.fulfill({ status: 500, json: {} }) : route.fallback());
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('alert')).toHaveText('That did not start. Check your connection and try again.');
	await expect(page.getByRole('button', { name: 'Start at the beginning' })).toBeVisible();
	fail = false;
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
});

test('Start over leaves a room the learner has not answered and goes back to the library', async (t) => {
	// Found on prod (critique, 2026-12-11): with nothing to lose, Start over did nothing, so a learner who
	// opened the wrong room had no way back to the library before answering.
	const { page } = await openApp(t, { viewport: { width: 1280, height: 900 } });
	await openTopic(page, /calling itself/);
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
	await expect(page.locator('#room-opening-question')).toBeVisible();
	const before = await page.evaluate((key) => localStorage.getItem(key), appConfig.chatConversationStorageKey);
	await page.locator('#menu-trigger').click();
	await Promise.all([page.waitForEvent('load'), page.locator('#start-over').click()]);
	await expect(page.getByRole('button', { name: 'Recursion', exact: true })).toBeVisible();
	assert.equal(await page.getByRole('region', { name: 'Room: Base case' }).count(), 0);
	assert.notEqual(await page.evaluate((key) => localStorage.getItem(key), appConfig.chatConversationStorageKey), before);
	assert.equal(await page.locator('#start-over-dialog').count(), 0);
});

for (const [name, options] of [['the library does not answer', { library: 'hangs' }], ['the session does not start', { session: 'hangs' }]]) {
	test(`a returning learner sees the plain Home, not a blank page, when ${name}`, async (t) => {
		const { page } = await openApp(t, { remembered: true, ...options });
		assert.equal(await page.evaluate(() => document.documentElement.dataset.library), 'on', 'Home waits for the library at first');
		await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
		await expect(page.locator('#message')).toBeVisible();
		assert.equal(await page.locator('.discovery').count(), 0);
	});
}

test('the menu washes the page with ink, not black, so light paper stays warm; dark keeps black', async (t) => {
	const { page } = await openApp(t, { library: false });
	const overlay = page.locator('[data-slot="sheet-overlay"]');
	await page.locator('#menu-trigger').click();
	await expect(overlay).toBeVisible();
	const light = await overlay.evaluate((node) => getComputedStyle(node).backgroundColor);
	assert.notEqual(light, 'rgba(0, 0, 0, 0.5)', 'no black at 50% over the cream');
	assert.match(light, /\/ 0\.2\)$/, `ink at 20%, got ${light}`);
	await page.emulateMedia({ colorScheme: 'dark' });
	// The new scheme lands on a later frame; wait for it rather than read the first one.
	await expect.poll(() => overlay.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0.5)');
});

test('a first visit waits on blank paper for the library, and never shows the plain Home before it', async (t) => {
	const { page } = await openApp(t, { library: 'hangs' });
	assert.equal(await page.evaluate(() => document.documentElement.dataset.library), 'on', 'a first visit waits too');
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeHidden();
	// The library never answers, so Home shows as it is once the wait ends.
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
});

// Slow-4G audit, 2026-12-14: on a slow phone the first visit showed the plain Home and then swapped the whole page
// for the library (layout shift 0.45), and the library slid 18px up after it showed.
test('on a slow phone the library lands once: the plain Home never shows first, however late the script', async (t) => {
	// The wait ended by itself 3 s after the first paint, before a slow phone had run the page's script.
	const { page } = await openApp(t, { init: watchHome, late: { script: 3_500 } });
	await expect(homeHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => window.homeSeen.plain), false, 'the plain Home showed before the library');
});

test('a page whose script cannot load shows Home at once, not after the wait for the library', async (t) => {
	const { page } = await openApp(t, { session: 'hangs', scriptFails: true });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible({ timeout: 2_000 });
});

test('once the session answers, its time limit no longer ends the wait for a library on its way', async (t) => {
	// The 5 s limit kept running after the session answered, so a desk still on its way at 5 s lost to the plain Home.
	const { page } = await openApp(t, { init: watchHome, late: { session: 4_500, maps: 1_500 } });
	await expect(homeHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => window.homeSeen.plain), false, 'the plain Home showed before the library');
});

// Either can land last on a busy machine. Until both have, Home is not on the page.
for (const [last, late] of [['library', { library: 300 }], ['conversation', { history: 300 }]]) {
	test(`the library lands where it stays when the ${last} comes last: Home does not ease its bottom space under it`, async (t) => {
		const { page } = await openApp(t, { init: watchHome, motion: true, late });
		await expect(homeHeading(page)).toBeVisible();
		await page.waitForTimeout(600);
		const tops = await page.evaluate(() => window.homeSeen.stageTops);
		assert.ok(tops.length > 5, `only ${tops.length} frames seen`);
		assert.equal(Math.max(...tops) - Math.min(...tops), 0, `the library moved after it showed: ${[...new Set(tops)].join(', ')}`);
	});
}

test('a first visit asks for the library with the session, and a guest minted now waits for no map list', async (t) => {
	// The library was asked for only after the session, and then waited on the learner's maps: round trips in a row,
	// about 0.6 s each on a slow phone. The library is the same for every learner, and a new guest owns no maps.
	const { page, asked } = await openApp(t, { fresh: true, late: { session: 1_000, maps: 1_500 } });
	await expect(homeHeading(page)).toBeVisible();
	await expect(page.getByRole('region', { name: 'From the library' })).toBeVisible();
	const api = asked.filter((line) => line.includes(' /api/') && !line.includes(appConfig.chatAgentPath));
	const libraryAsked = api.indexOf(`GET ${appConfig.libraryPath}`);
	assert.ok(libraryAsked !== -1 && libraryAsked < api.indexOf(`POST ${appConfig.sessionPath}`), api.join(', '));
	assert.ok(!api.includes(`GET ${appConfig.mapsPath}`), `a new guest's Home asked for maps: ${api.join(', ')}`);
});

test('an invite link does not hold Home: the library lands while the claim is still on its way', async (t) => {
	// Pilot learners open invite links (/?invite=<code>), and Home waited for the claim: one more round trip, and a
	// claim that never answered kept the library away for good.
	const { page, asked } = await openApp(t, { invite: 'hangs', path: '/?invite=pilot-a1b2c3' });
	await expect(homeHeading(page)).toBeVisible();
	assert.ok(asked.includes(`POST ${appConfig.sessionPath}/invite`), 'the invite is still claimed');
});

test('with curated maps off, the browser remembers it, so the next visit shows Home at once', async (t) => {
	const { page, context, origin } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	assert.equal(await page.evaluate((key) => localStorage.getItem(key), appConfig.libraryStorageKey), '');
	const next = await context.newPage();
	await next.goto(origin, { waitUntil: 'commit' });
	await next.waitForFunction(() => document.body);
	assert.equal(await next.evaluate(() => document.documentElement.dataset.library), undefined);
	await next.close();
});

test('with curated maps off, Home shows before the composer mounts, so it never turns on hidden', async (t) => {
	const { page } = await openApp(t, { library: false, init: () => {
		const fetchFirst = window.fetch;
		window.fetchLog = [];
		window.fetch = (input, ...rest) => {
			window.fetchLog.push(`${new URL(String(input instanceof Request ? input.url : input), location.href).pathname} ${document.documentElement.dataset.library}`);
			return fetchFirst(input, ...rest);
		};
	} });
	await expect(page.locator('#message')).toBeEnabled();
	// The conversation load can turn the composer on before React's effects run, so Home must already show.
	const load = (await page.evaluate(() => window.fetchLog)).find((line) => line.startsWith(`${appConfig.chatAgentPath}/`));
	assert.match(load, / undefined$/);
});

test('History opens as a page on paper: a fade with no zoom and no dark overlay', async (t) => {
	const { page } = await openApp(t, { library: false, motion: true, viewport: { width: 1440, height: 900 } });
	await page.locator('#menu-trigger').click();
	await page.locator('#history-trigger').click();
	const dialog = page.locator('#history-dialog');
	await expect(dialog).toBeVisible();
	assert.equal(await dialog.evaluate((node) => getComputedStyle(node).getPropertyValue('--tw-enter-scale').trim()), '1');
	assert.equal(await page.locator('[data-slot="dialog-overlay"]').evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
});

test('while an answer is checked, its question and the answer stay on screen with one quiet line', async (t) => {
	// Phone audit, 2026-12-12: during the hold the question vanished and the field emptied, so a learner
	// looking at the foot of a phone saw a blank box and a dashed key, with no sign the answer was being read.
	let release;
	const graded = new Promise((resolve) => { release = resolve; });
	const { page } = await openApp(t, { grade: async () => { await graded; return { json: { mark: 'solid' } }; } });
	t.after(() => release());
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	const said = 'It checks for n == 0 and stops there.';
	await answer.fill(said);
	await page.getByRole('button', { name: 'Send answer' }).click();
	const question = page.locator('.discovery-question');
	await expect(page.getByText('Checking your answer', { exact: true })).toBeVisible();
	await expect(question).toHaveText(/What must it check first/);
	await expect.poll(() => question.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThanOrEqual(0.4);
	assert.equal(await question.evaluate((element) => getComputedStyle(element).filter), 'none', 'no blurred words');
	await expect(answer).toHaveValue(said);
	await expect(answer).not.toBeEditable();
	// After the hold the next question takes the field, empty, and the line goes.
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(answer).toHaveValue('');
	await expect(answer).toBeEditable();
	await expect(page.getByText('Checking your answer', { exact: true })).toBeHidden();

	// Back during the hold leaves no sent answer waiting in the field for the next question.
	await answer.fill('5! is 5 times 4!.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText('Checking your answer', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Carry on' }).click();
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await expect(answer).toHaveValue('');
});

test('on a phone, long answers never push the next writing field off the screen', async (t) => {
	const { page } = await openApp(t);
	await openTopic(page, /Why can a positive test/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	for (const said of ['The base rate is the 95%. It is the basic rate the test gets it right, I think.', '7% I think. It means 7% of the tests come out wrong for everyone.']) {
		await answer.fill(said);
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect(answer).toHaveValue('');
		await expect(answer).toBeEditable();
	}
	await expect(page.getByText(/how many people test positive in total/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Send answer' })).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('button', { name: 'I don’t know yet' })).toBeInViewport({ ratio: 1 });
});

test('keyboard focus stays on the result headline when the grades land', async (t) => {
	let release;
	const held = new Promise((resolve) => { release = resolve; });
	const { page } = await openApp(t, { grade: async (body) => {
		if (body.roomId === 'call-stack') await held;
		return { json: { mark: 'solid' } };
	} });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	for (const question of [/What must it check first/, /factorial of 5/, /What does f\(3\) print/]) {
		await expect(page.getByText(question)).toBeVisible();
		await page.getByRole('button', { name: 'I don’t know yet' }).click();
	}
	const headline = page.getByRole('heading', { level: 1 });
	await expect(headline).toHaveText('Reading your answers…');
	await expect(headline).toBeFocused();
	assert.equal(await page.getByRole('button', { name: /^Start with/ }).count(), 0, 'no suggestion before every grade is in');
	release();
	await expect(headline).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await expect(headline).toBeFocused();
});

test('Back keeps the learner\'s answers, and only another map starts clean', async (t) => {
	const { page, posts } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at n == 0.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('half a thought');

	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.getByText('“It stops at n == 0.”')).toBeVisible();
	await expect(page.getByText('Your answer is kept.')).toBeVisible();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Carry on' }).click();
	// Placement goes on at the second question, with the first answer and the draft where they were.
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Your answer' })).toHaveValue('half a thought');
	assert.deepEqual(await cardMarks(page), ['solid', 'here', 'open']);
	assert.equal(posts.length, 1, 'the kept answer is not sent again');

	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'See where I stand' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await openTopic(page, /Why can a positive test/);
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	assert.equal(await page.locator('.discovery-said').count(), 0);
	// The long course title is a caption of two lines at most.
	const source = await page.locator('.discovery-source').evaluate((line) => ({ height: line.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(line).lineHeight) }));
	assert.ok(source.height <= source.lineHeight * 2 + 1, `the source line is ${source.height}px high`);
});
