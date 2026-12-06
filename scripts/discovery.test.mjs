import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The discovery start in a real browser, with the server's routes scripted. Failure cases: the library
// shows while curated maps are off, or hides the composer; Send works on an empty answer; typed text
// carries into the next question; fog stays on an answered room; a failed grade stops the learner or
// reads as wrong; "Begin with" opens no room, or leaves the opener unsent; Home stays blank when the
// library hangs or the session fails; words typed during the hold land on the next question; focus
// leaves the result headline when grades land; Back drops the learner's answers; the Begin button
// is below the fold on a phone; long answers push the third writing field off a phone screen.
// The fast check runs three stages at once, and each step here loads a page from Vite.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'discovery-test';
const home = `${userId}:curated-recursion`;

/** `library`: true, false (off) or 'hangs'. `session`: true or 'hangs'. `remembered`: the learner saw the library last time. */
async function openApp(t, { library = true, remembered = false, session = true, linkAfterMs = 0, viewport = { width: 390, height: 844 },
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
	const context = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
	const posts = [];
	const messages = [];
	const settlements = [];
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
				await new Promise((resolve) => { setTimeout(resolve, linkAfterMs); });
				return route.fulfill({ json: { linked: true } });
			}
			messages.push({ role: 'user', display: 'visible', submissionId: 'opener', parts: [{ type: 'text', text: body.body }] });
			return route.fulfill({ status: 202, json: { submissionId: 'opener' } });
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
	return { page, posts };
}

const fog = (page) => page.locator('.discovery-trail .discovery-room').evaluateAll((rooms) => rooms.map((room) => room.dataset.fog ?? 'clear'));

test('with curated maps off, Home is the plain composer', async (t) => {
	const { page } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	await expect(page.getByRole('list', { name: 'Ways to start' })).toBeVisible();
	assert.equal(await page.locator('.discovery, .discovery-own').count(), 0);
	assert.equal(await page.locator('#message').getAttribute('placeholder'), 'e.g. recursion, or why tides happen');
});

test('the library lists each question over the composer, which still starts any topic', async (t) => {
	const { page, posts } = await openApp(t);
	await expect(page.getByRole('heading', { name: 'What would you like to understand?' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeHidden();
	assert.deepEqual(await page.locator('.discovery-topic').allInnerTexts(), [
		'How can a function solve a problem by calling itself?\nRecursion · Harvard CS50x',
		'Why can a positive test still mean you are probably fine?\nBase rates and test results · Yale PSYC 110',
		'Is the right act the one that makes the most people happy?\nUtilitarianism · Harvard Justice']);
	for (const row of await page.locator('.discovery-topic').all()) assert.ok((await row.boundingBox()).height >= 44);
	await expect(page.getByText('Or name your own')).toBeVisible();
	const field = page.getByRole('textbox', { name: /Or name your own/ });
	assert.equal(await field.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	await field.fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('.discovery')).toBeHidden();
	assert.deepEqual(posts.map((post) => post.body.body), ['Why do tides happen?']);
});

test('the preview shows the map, and placement asks three questions as fog lifts room by room', async (t) => {
	const marks = { 'base-case': 'solid', 'recursive-step': 'partly' };
	const { page, posts } = await openApp(t, { linkAfterMs: 400,
		grade: (body) => body.roomId === 'call-stack' ? { status: 500, json: {} } : { json: { mark: marks[body.roomId] } } });
	await page.getByRole('button', { name: /How can a function solve a problem/ }).click();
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
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('You have Base case. Recursive step is half there.');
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
	await page.getByRole('button', { name: 'Begin with Merge sort' }).click();
	await expect(page.getByRole('button', { name: 'Opening…' })).toBeDisabled();
	// The room opens through the practice link, and the learner's opener is sent for them.
	await expect(page.locator('#active-turn')).toContainText('I want to start with "Merge sort" on my Recursion map.');
	const [save, link, opener] = posts.slice(3);
	assert.deepEqual({ id: save.id, action: save.action, body: save.body }, { id: home, action: 'placement', body: {} });
	assert.deepEqual({ action: link.action, body: link.body }, { action: 'map/link', body: { from: home, roomId: 'merge-sort' } });
	assert.equal(opener.id, link.id, 'the opener goes to the linked conversation');
	assert.equal(opener.body.body, 'I want to start with "Merge sort" on my Recursion map. By the end I want to trace how merge sort splits a list and merges the sorted halves.');
	await expect(page.locator('.discovery')).toBeHidden();
});

test('"Start at the beginning" skips the questions and suggests the first room', async (t) => {
	const { page, posts } = await openApp(t, { viewport: { width: 1280, height: 900 } });
	await page.getByRole('button', { name: /Is the right act/ }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start at the beginning.');
	await expect(page.getByRole('radio', { name: /^Judging by consequences/ })).toBeChecked();
	assert.deepEqual(posts, []);
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await expect(page.getByRole('button', { name: /Is the right act/ })).toBeFocused();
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

test('on a phone, long answers never push the next writing field off the screen', async (t) => {
	const { page } = await openApp(t);
	await page.getByRole('button', { name: /Why can a positive test/ }).click();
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
	await page.getByRole('button', { name: /How can a function solve a problem/ }).click();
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
	await expect(headline).toHaveText('You have Base case, Recursive step and Call stack. On to what comes next.');
	await expect(headline).toBeFocused();
});

test('Back keeps the learner\'s answers, and only another map starts clean', async (t) => {
	const { page, posts } = await openApp(t);
	await page.getByRole('button', { name: /How can a function solve a problem/ }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at n == 0.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('half a thought');

	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.getByText('“It stops at n == 0.”')).toBeVisible();
	await expect(page.getByText('Your answer is kept.')).toBeVisible();
	await page.getByRole('button', { name: 'All questions' }).click();
	await page.getByRole('button', { name: /How can a function solve a problem/ }).click();
	await page.getByRole('button', { name: 'Carry on' }).click();
	// Placement goes on at the second question, with the first answer and the draft where they were.
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Your answer' })).toHaveValue('half a thought');
	assert.deepEqual(await fog(page), ['clear', 'near', 'far', 'far', 'far', 'far', 'far']);
	assert.equal(posts.length, 1, 'the kept answer is not sent again');

	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('You have Base case, Recursive step and Call stack. On to what comes next.');
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'See where I stand' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('You have Base case, Recursive step and Call stack. On to what comes next.');
	// "Start at the beginning" keeps the answers too, and begins in the first room.
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('radio', { name: /^Base case/ })).toBeChecked();
	await expect(page.getByText('“It stops at n == 0.”')).toBeVisible();

	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await page.getByRole('button', { name: /Why can a positive test/ }).click();
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	assert.equal(await page.locator('.discovery-said').count(), 0);
	// The long course title is a caption of two lines at most.
	const source = await page.locator('.discovery-source').evaluate((line) => ({ height: line.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(line).lineHeight) }));
	assert.ok(source.height <= source.lineHeight * 2 + 1, `the source line is ${source.height}px high`);
});
