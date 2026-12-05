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
// reads as wrong; "Begin with" opens no room, or leaves the opener unsent.
// The fast check runs three stages at once, and each step here loads a page from Vite.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'discovery-test';
const home = `${userId}:curated-recursion`;

async function openApp(t, { library = true, viewport = { width: 390, height: 844 }, grade = () => ({ json: { mark: 'solid' } }) } = {}) {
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
	await context.route('**/*', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return library ? route.fulfill({ json: { library: curatedLibrary() } }) : route.fulfill({ status: 404, json: {} });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (request.method() === 'POST') {
			const body = request.postDataJSON();
			posts.push({ id, action, body });
			if (action === 'placement') return body.roomId ? route.fulfill(grade(body)) : route.fulfill({ json: { saved: true } });
			if (action === 'map/link') return route.fulfill({ json: { linked: true } });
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
	await expect(page.locator('#message')).toBeEnabled();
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
	const { page, posts } = await openApp(t, { grade: (body) => body.roomId === 'call-stack' ? { status: 500, json: {} } : { json: { mark: marks[body.roomId] } } });
	await page.getByRole('button', { name: /How can a function solve a problem/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' })).toBeFocused();
	await expect(page.getByText('Seven ideas. By the end you can write and trace recursive functions.')).toBeVisible();
	assert.equal(await page.getByRole('list', { name: 'The Recursion map' }).getByRole('listitem').count(), 7);
	await expect(page.getByText('From Harvard CS50x, Week 3: Algorithms')).toBeVisible();
	await expect(page.locator('.dock')).toBeHidden();

	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	const send = page.getByRole('button', { name: 'Send answer' });
	await expect(answer).toBeFocused();
	assert.equal(await answer.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	await expect(page.getByText(/What must it check first/)).toBeVisible();
	assert.deepEqual(await fog(page), ['near', 'far', 'far', 'far', 'far', 'far', 'far']);
	await expect(send).toBeDisabled();
	await answer.fill('   ');
	await expect(send).toBeDisabled();
	assert.deepEqual(posts, [], 'nothing is sent before the learner answers');

	await answer.fill('It stops at n == 0, or the calls never end.');
	await send.click();
	await expect(answer).toHaveValue('');
	await expect(page.getByText('“It stops at n == 0, or the calls never end.”')).toBeVisible();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	assert.deepEqual(await fog(page), ['clear', 'near', 'far', 'far', 'far', 'far', 'far']);
	await expect(answer).toBeFocused();

	await answer.fill('5! is 5 times 4!');
	await answer.press('Control+Enter');
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();

	// The third grade failed: that room is not checked, and the learner still gets a result.
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('You have Base case. Recursive step is half there.');
	assert.deepEqual(posts.map(({ id, action, body }) => ({ id, action, body })), [
		{ id: home, action: 'placement', body: { roomId: 'base-case', answer: 'It stops at n == 0, or the calls never end.' } },
		{ id: home, action: 'placement', body: { roomId: 'recursive-step', answer: '5! is 5 times 4!' } },
		{ id: home, action: 'placement', body: { roomId: 'call-stack', dontKnow: true } }]);
	assert.deepEqual(await page.locator('.discovery-mark').evaluateAll((all) => all.map((mark) => mark.dataset.mark ?? '')),
		['solid', 'partly', 'unchecked', '', '', '', '']);
	await expect(page.getByText('Not checked', { exact: true })).toBeVisible();
	const suggested = page.getByRole('button', { name: /^Recursive step/ });
	await expect(suggested).toHaveAttribute('aria-pressed', 'true');
	await expect(suggested).toContainText('Begin here');
	for (const row of await page.locator('button.discovery-room').all()) assert.ok((await row.boundingBox()).height >= 44);

	await page.getByRole('button', { name: /^Merge sort/ }).click();
	await expect(suggested).toHaveAttribute('aria-pressed', 'false');
	await page.getByRole('button', { name: 'Begin with Merge sort' }).click();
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
	await expect(page.getByRole('button', { name: /^Judging by consequences/ })).toHaveAttribute('aria-pressed', 'true');
	assert.deepEqual(posts, []);
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await expect(page.getByRole('button', { name: /Is the right act/ })).toBeFocused();
	await expect(page.locator('#chat')).toBeVisible();
});
