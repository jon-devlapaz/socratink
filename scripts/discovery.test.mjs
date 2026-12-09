import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor, curatedLibrary } from '../src/learning/curated-maps.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The discovery start in a real browser, with the server's routes scripted. Failure cases: the library
// shows while curated maps are off, or hides the composer, or shows every question at once (founder,
// 2026-12-06: "a big wall of text"); Send works on an empty answer; typed text
// carries into the next question; fog stays on an answered room; a failed grade stops the learner or
// reads as wrong; "Begin with" opens no room, or sends words in the learner's name instead of opening on
// the room (founder, 2026-12-06: "it just puts a prompt in the box"); Home stays blank when the
// library hangs or the session fails; words typed during the hold land on the next question; focus
// leaves the result headline when grades land; Back drops the learner's answers; the Begin button
// is below the fold on a phone; long answers push the third writing field off a phone screen; a first
// visit shows the plain Home and then swaps the whole page for the library.
// The fast check runs three stages at once, and each step here loads a page from Vite.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'discovery-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedFor('recursion');

/** `library`: true, false (off) or 'hangs'. `session`: true or 'hangs'. `remembered`: the learner saw the library last time. */
async function openApp(t, { motion = false, library = true, remembered = false, session = true, linkAfterMs = 0, viewport = { width: 390, height: 844 }, openingFails = 0, init,
	grade = () => ({ json: { mark: 'solid' } }) } = {}) {
	const server = await createServer({
		configFile: fileURLToPath(new URL('../vite.config.ui.ts', import.meta.url)),
		envDir: false,
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport, reducedMotion: motion ? 'no-preference' : 'reduce', serviceWorkers: 'block' });
	const posts = [];
	const messages = [];
	const settlements = [];
	const linked = new Map();
	if (init) await context.addInitScript(init);
	if (remembered) await context.addInitScript((key) => localStorage.setItem(key, '1'), appConfig.libraryStorageKey);
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) {
			if (session === 'hangs') return;
			return route.fulfill({ json: { userId, aliases: [], kind: 'registered', ...(library ? { library: true } : {}) } });
		}
		if (url.pathname === appConfig.libraryPath && library === 'hangs') return;
		if (url.pathname === appConfig.libraryPath) return library ? route.fulfill({ json: { library: curatedLibrary() } }) : route.fulfill({ status: 404, json: {} });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (request.method() === 'POST') {
			const body = request.postDataJSON();
			posts.push({ id, action, body });
			if (action === 'placement') return body.roomId ? route.fulfill(await grade(body)) : route.fulfill({ json: { saved: true } });
			if (action === 'map/link') {
				linked.set(id, body.roomId);
				await new Promise((resolve) => { setTimeout(resolve, linkAfterMs); });
				return route.fulfill({ json: { linked: true } });
			}
			messages.push({ role: 'user', display: 'visible', submissionId: 'first', parts: [{ type: 'text', text: body.body }] });
			return route.fulfill({ status: 202, json: { submissionId: 'first' } });
		}
		// The server's opening for a begun room (room-start.ts): a half-there room finishes on its lesson.
		if (action === 'opening') {
			if (openingFails > 0 && linked.has(id)) { openingFails -= 1; return route.fulfill({ status: 500, json: {} }); }
			const roomId = linked.get(id);
			if (!roomId) return route.fulfill({ status: 404, json: {} });
			const room = recursion.map.rooms.find((entry) => entry.id === roomId);
			return route.fulfill({ json: { opening: { roomTitle: room.title, canDo: room.canDo, move: 'finish',
				lesson: recursion.lessons.get(roomId), question: recursion.checks.get(roomId)[1].prompt } } });
		}
		if (action === 'map') return route.fulfill({ json: { map: null } });
		if (action === 'events') return route.abort();
		return route.fulfill({ json: { v: 1, conversationId: id, messages: [...messages], settlements: [...settlements] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(origin);
	if (session === true) await expect(page.locator('#message')).toBeEnabled();
	return { page, posts, context, origin };
}

/** The library shows one question at a time: flip to the one asked for, then press Start. */
async function openTopic(page, hook) {
	for (let flips = 0; !hook.test(await page.locator('.discovery-hook').innerText()); flips += 1) {
		assert.ok(flips < 3, `no library question matches ${hook}`);
		await page.getByRole('button', { name: 'Show me another' }).click();
	}
	await page.getByRole('button', { name: 'Start', exact: true }).click();
}

const fog = (page) => page.locator('.discovery-trail .discovery-room').evaluateAll((rooms) => rooms.map((room) => room.dataset.fog ?? 'clear'));

test('with curated maps off, Home is the plain composer', async (t) => {
	const { page } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	await expect(page.getByRole('list', { name: 'Ways to start' })).toBeVisible();
	assert.equal(await page.locator('.discovery, .discovery-own').count(), 0);
	assert.equal(await page.locator('#message').getAttribute('placeholder'), 'e.g. recursion, or why tides happen');
});

test('the library shows one question at a time over the composer, which still starts any topic', async (t) => {
	const { page, posts } = await openApp(t);
	await expect(page.getByRole('heading', { name: 'What would you like to understand?' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeHidden();
	const card = page.locator('.discovery-card');
	const seen = [];
	for (let n = 0; n < 4; n += 1) {
		await expect(card).toHaveCount(1);
		const lines = await card.locator('.discovery-field, .discovery-hook, .discovery-caption').evaluateAll((each) => each.map((line) => line.textContent));
		seen.push([...lines, await page.locator('.living-map').getByRole('listitem').count()]);
		await page.getByRole('button', { name: 'Show me another' }).click();
	}
	assert.deepEqual(seen, [
		['Computer science', 'How can a function solve a problem by calling itself?', 'Recursion · Harvard CS50x', 7],
		['Psychology', 'Why can a positive test still mean you are probably fine?', 'Base rates and test results · Yale PSYC 110', 7],
		['Humanities', 'Is the right act the one that makes the most people happy?', 'Utilitarianism · Harvard Justice', 7],
		['Computer science', 'What turns a language model into an agent that can do real work?', 'Engineering AI agents · Stanford CS329Z', 8]]);
	// The field reads first, at the top of the card.
	assert.ok((await card.locator('.discovery-field').boundingBox()).y < (await card.locator('.discovery-hook').boundingBox()).y);
	// Round again, and a swipe left flips too.
	await expect(page.locator('.discovery-hook')).toHaveText(/How can a function/);
	await expect(page.getByRole('button', { name: 'Show me another' })).toBeFocused();
	const box = await card.boundingBox();
	await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 4 });
	await page.mouse.up();
	await expect(page.locator('.discovery-hook')).toHaveText(/Why can a positive test/);
	const start = page.getByRole('button', { name: 'Start', exact: true });
	assert.ok((await start.boundingBox()).height >= 44);
	assert.equal(await start.getAttribute('aria-describedby'), 'discovery-hook-base-rates');
	await expect(page.getByText('Or name your own')).toBeVisible();
	const field = page.getByRole('textbox', { name: /Or name your own/ });
	assert.equal(await field.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	await field.fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('.discovery')).toBeHidden();
	assert.deepEqual(posts.map((post) => post.body.body), ['Why do tides happen?']);
});

test('questions slide: the card leaves and the next comes in, and a short drag snaps back', async (t) => {
	const { page } = await openApp(t, { motion: true });
	const card = page.locator('.discovery-card');
	const hook = page.locator('.discovery-hook');
	const transform = () => card.evaluate((element) => element.style.transform);
	await page.getByRole('button', { name: 'Show me another' }).click();
	// Mid-flight the card is off its place, by transform only; then the next question settles on it.
	assert.match(await transform(), /translate3d\(-?\d/);
	await expect(hook).toHaveText(/Why can a positive test/);
	await expect.poll(transform).toBe('');
	await expect.poll(() => card.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
	// A short slow drag is not a choice: the same question comes back.
	const box = await card.boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	for (let x = 0; x <= 60; x += 6) { await page.mouse.move(box.x + box.width / 2 - x, box.y + box.height / 2); await page.waitForTimeout(30); }
	await page.waitForTimeout(120);
	await page.mouse.up();
	await expect.poll(transform).toBe('');
	await expect(hook).toHaveText(/Why can a positive test/);
});

test('the library draws the topic map under Start, with an example walk that holds still on reduced motion', async (t) => {
	const { page } = await openApp(t);
	const map = page.getByRole('figure', { name: 'The Recursion map, with an example walk' });
	await expect(map).toBeVisible();
	const rooms = map.getByRole('list', { name: '7 rooms' }).getByRole('listitem');
	assert.equal(await rooms.count(), 7);
	const marks = () => map.locator('.living-map-room').evaluateAll((each) => each.map((room) => [room.textContent,
		room.dataset.room + (room.dataset.here === undefined ? '' : ' here') + (room.dataset.due === undefined ? '' : ' due')]));
	// One still frame: the first room cleared, the second asked again, the third answered, the fourth being read.
	const still = Object.fromEntries(await marks());
	assert.equal(still['Base case'], 'cleared');
	assert.equal(still['Recursive step'], 'later due');
	assert.equal(still['Call stack'], 'later');
	assert.equal(still['Infinite recursion'], 'open here');
	await page.waitForTimeout(2600);
	assert.deepEqual(Object.fromEntries(await marks()), still);
	// Start stays above the map, in reach.
	assert.ok((await page.locator('.discovery-primary').boundingBox()).y < (await map.boundingBox()).y);
	// The key names every mark the walk uses.
	// A title names the map and one line tells the walk, instead of a key to learn.
	await expect(map.locator('.living-map-title')).toHaveText('Recursion · 7 ideas');
	await expect(map.locator('figcaption')).toHaveText('Example · Base case, cleared');
	// First rooms on top and the goal, a square as in the preview, at the foot.
	const top = async (name) => (await map.locator('.living-map-room', { hasText: name }).boundingBox()).y;
	assert.ok(await top('Base case') < await top('Write a recursion'));
	assert.equal(await map.locator('.living-map-room[data-goal] .skill-map-node').evaluate((node) => getComputedStyle(node).borderRadius), '4px');
});

test('with motion on, the example walk moves from room to room, and on a wide screen the map stands beside the question', async (t) => {
	const { page } = await openApp(t, { motion: true, viewport: { width: 1440, height: 1000 } });
	const map = page.locator('.living-map');
	const reading = () => map.locator('.living-map-room[data-here]').allTextContents();
	await expect(map.locator('.living-map-room[data-here]')).toHaveText('Base case');
	await expect(map.locator('figcaption')).toHaveText('Example · Base case, being read');
	await expect(map.locator('.living-map-room[data-here]')).toHaveText('Recursive step', { timeout: 4000 });
	assert.deepEqual(await reading(), ['Recursive step']);
	await expect(map.locator('figcaption')).toHaveText('Example · Base case, answered from memory');
	await expect(map.locator('.living-map-room[data-room="cleared"]')).toHaveCount(0);
	const hook = await page.locator('.discovery-hook').boundingBox();
	const box = await map.locator('.living-map-graph').boundingBox();
	assert.ok(box.x > hook.x + 500, `map at ${box.x} sits beside the column at ${hook.x}`);
	assert.ok(box.x + box.width <= 1440, 'map stays on screen');
	// The title sits on the field line, and the map adds no height: the composer stays under the actions.
	const field = await page.locator('.discovery-field').boundingBox();
	assert.ok(Math.abs((await map.locator('.living-map-title').boundingBox()).y - field.y) < 12, 'title on the field line');
	const another = await page.getByRole('button', { name: 'Show me another' }).boundingBox();
	const composer = await page.locator('#message').boundingBox();
	assert.ok(composer.y - (another.y + another.height) < 160, `composer ${composer.y} close under actions ${another.y}`);
	// The map is fully visible: nothing under the stage clips its goal.
	await expect(map.locator('.living-map-room[data-goal]')).toBeInViewport({ ratio: 1 });
});

test('the preview shows the map, and placement asks three questions as fog lifts room by room', async (t) => {
	const marks = { 'base-case': 'solid', 'recursive-step': 'partly' };
	const { page, posts } = await openApp(t, { linkAfterMs: 400,
		grade: (body) => body.roomId === 'call-stack' ? { status: 500, json: {} } : { json: { mark: marks[body.roomId] } } });
	await openTopic(page, /How can a function solve a problem/);
	await expect(page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' })).toBeFocused();
	await expect(page.getByText('Seven ideas. By the end you can write and trace recursive functions.')).toBeVisible();
	assert.equal(await page.getByRole('list', { name: 'The Recursion map' }).getByRole('listitem').count(), 7);
	await expect(page.getByText('From Harvard CS50x, Week 3: Algorithms')).toBeVisible();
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
	assert.deepEqual(await fog(page), ['near', 'far', 'far', 'far', 'far', 'far', 'far']);
	await expect(send).toBeDisabled();
	await answer.fill('   ');
	await expect(send).toBeDisabled();
	assert.deepEqual(posts, [], 'nothing is sent before the learner answers');

	await answer.fill('It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.');
	await send.click();
	// During the hold the answered question leaves and the field takes no words: none land on the next question.
	await expect(page.locator('.discovery-question')).toHaveAttribute('data-leaving', 'true');
	await expect(answer).toBeFocused();
	await page.keyboard.type('late words');
	await expect(page.getByText('“It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.”')).toBeVisible();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.locator('.discovery-question')).not.toHaveAttribute('data-leaving');
	await expect(answer).toHaveValue('');
	await expect(answer).toBeEditable();
	assert.deepEqual(await fog(page), ['clear', 'near', 'far', 'far', 'far', 'far', 'far']);
	await expect(answer).toBeFocused();

	await answer.fill('5! is 5 times 4!, and 4! is the smaller problem.');
	await answer.press('Control+Enter');
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();

	// The third grade failed: that room is not checked, and the learner still gets a result.
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case looks solid. Recursive step is half there.');
	assert.deepEqual(posts.map(({ id, action, body }) => ({ id, action, body })), [
		{ id: home, action: 'placement', body: { roomId: 'base-case', answer: 'It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.' } },
		{ id: home, action: 'placement', body: { roomId: 'recursive-step', answer: '5! is 5 times 4!, and 4! is the smaller problem.' } },
		{ id: home, action: 'placement', body: { roomId: 'call-stack', dontKnow: true } }]);
	assert.deepEqual(await page.locator('.discovery-mark').evaluateAll((all) => all.map((mark) => mark.dataset.mark ?? '')),
		['solid', 'partly', 'unchecked', '', '', '', '']);
	await expect(page.getByText('Not checked', { exact: true })).toBeVisible();
	// The rooms are one radio group, and the suggested room is the checked one.
	const rooms = page.getByRole('group', { name: 'Where to begin' }).getByRole('radio');
	assert.equal(await rooms.count(), 7);
	const suggested = page.getByRole('radio', { name: /^Recursive step/ });
	await expect(suggested).toBeChecked();
	await expect(page.locator('.discovery-pick', { has: suggested })).toContainText('Begin here');
	for (const row of await page.locator('.discovery-pick').all()) assert.ok((await row.boundingBox()).height >= 44);
	for (const radio of await rooms.all()) assert.ok((await radio.boundingBox()).height >= 44, 'the whole row takes the tap');
	// On a phone the way on is in view with no scrolling.
	const beginBox = await page.getByRole('button', { name: 'Begin with Recursive step' }).boundingBox();
	assert.equal(await page.locator('.conversation-layout').evaluate((layout) => layout.scrollTop), 0);
	assert.ok(beginBox.y + beginBox.height <= 844, `the Begin button ends at ${beginBox.y + beginBox.height}px of 844px`);

	await page.getByRole('radio', { name: /^Merge sort/ }).check();
	await expect(suggested).not.toBeChecked();
	await expect(page.getByRole('button', { name: 'Begin with Merge sort' })).toBeVisible();
	await suggested.check();
	await page.getByRole('button', { name: 'Begin with Recursive step' }).click();
	await expect(page.getByRole('button', { name: 'Opening…' })).toBeDisabled();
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
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	for (let n = 0; n < 3; n += 1) await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await page.getByRole('button', { name: 'Begin with Base case' }).click();
	const opening = page.getByRole('region', { name: 'Room: Base case' });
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

test('"Start at the beginning" skips the questions and suggests the first room', async (t) => {
	const { page, posts } = await openApp(t, { viewport: { width: 1280, height: 900 } });
	await openTopic(page, /Is the right act/);
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start at the beginning.');
	await expect(page.getByRole('radio', { name: /^Judging by consequences/ })).toBeChecked();
	assert.deepEqual(posts, []);
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await expect(page.locator('.discovery-hook')).toHaveText(/Is the right act/);
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeFocused();
	await expect(page.locator('#chat')).toBeVisible();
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
	await expect(page.getByText(/How many people test positive/)).toBeVisible();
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
	assert.equal(await page.getByRole('button', { name: /^Begin with/ }).count(), 0, 'no suggestion before every grade is in');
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
	await page.getByRole('button', { name: 'All questions' }).click();
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Carry on' }).click();
	// Placement goes on at the second question, with the first answer and the draft where they were.
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Your answer' })).toHaveValue('half a thought');
	assert.deepEqual(await fog(page), ['clear', 'near', 'far', 'far', 'far', 'far', 'far']);
	assert.equal(posts.length, 1, 'the kept answer is not sent again');

	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'See where I stand' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	// "Start at the beginning" keeps the answers too, and begins in the first room.
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('radio', { name: /^Base case/ })).toBeChecked();
	await expect(page.getByText('“It stops at n == 0.”')).toBeVisible();

	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await openTopic(page, /Why can a positive test/);
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	assert.equal(await page.locator('.discovery-said').count(), 0);
	// The long course title is a caption of two lines at most.
	const source = await page.locator('.discovery-source').evaluate((line) => ({ height: line.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(line).lineHeight) }));
	assert.ok(source.height <= source.lineHeight * 2 + 1, `the source line is ${source.height}px high`);
});
