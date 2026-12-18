import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { gauntletTopics } from '../src/learning/gauntlet-content.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The gauntlet's stage in a real browser. Expensive pass item 10 (2026-12-14): the listener was a lit sphere that
// swelled while it spoke, like a voice assistant; the question jumped about 45px as the answer field left for
// "Checking…" and again when the verdict came; and the learner's answer left the screen while it was checked.
// DESIGN.md: keep the question in place as controls appear or a reply ends. Failure cases: the listener or the
// question moves between the start, the open answer, the check and the verdict; the answer leaves the screen or
// stays editable while it is checked; a failed check leaves the answer locked; the listener moves, swells or
// shines while it speaks.
const answer = 'It is what you give up, the best other option.';
const child = gauntletTopics['opportunity-cost'].listeners[0];
let server;
let browser;
let origin;

before(async () => {
	server = await createServer({
		configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname, cacheDir: new URL('../.cache/vite-gauntlet-stage', import.meta.url).pathname,
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	await listenOnFreePort(server);
	browser = await chromium.launch({ headless: true });
	origin = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
	try { await browser?.close(); } finally { await server?.close(); }
});

/** A new learner on the gauntlet. Speech ends only when the Voice switch cancels it, so the listener can be held
 * speaking. `grade` answers the grading request: 'pass' when `release` is called, or 'fail' at once. */
async function gauntlet(t, { width = 390, height = 844, grade = 'pass' } = {}) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: width < 600 });
	t.after(() => context.close());
	await context.addInitScript(() => {
		const utterances = [];
		Object.defineProperty(window, 'speechSynthesis', { value: {
			speak(utterance) { utterances.push(utterance); },
			cancel() { for (const utterance of utterances.splice(0)) utterance.onend?.(); },
		} });
	});
	let release;
	const released = new Promise((done) => { release = done; });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: 'guest-gauntlet-stage', aliases: [], kind: 'guest' } });
		if (url.pathname.startsWith('/api/') && url.pathname.endsWith('/gauntlet') && route.request().method() === 'POST') {
			if (grade === 'fail') return route.abort('connectionfailed');
			await released;
			return route.fulfill({ json: { grade: { points: child.ask.points.map(() => true), misconception: false } } });
		}
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(`${origin}/gauntlet.html`);
	await expect(page.locator('#begin')).toBeEnabled();
	return { page, release };
}

const topOf = (page, selector) => page.locator(selector).evaluate((element) => element.getBoundingClientRect().top);

test('the listener and the question hold still from the start through the check to the verdict, and the answer stays in view while it is checked', async (t) => {
	for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1080 }]) {
		const { page, release } = await gauntlet(t, viewport);
		const at = `at ${viewport.width}px`;
		const listener = await topOf(page, '#orb');
		await page.getByRole('switch', { name: 'Voice' }).tap();
		await page.locator('#begin').tap();
		await expect(page.locator('#answer')).toBeVisible();
		assert.ok(Math.abs(await topOf(page, '#orb') - listener) <= 1, `the listener holds its place when the first question comes ${at}`);
		const question = await topOf(page, '#question');
		const tops = { open: question };
		await page.locator('#message').fill(answer);
		tops.typed = await topOf(page, '#question');
		await page.locator('#message').press('Enter');
		await expect(page.getByText('Checking…')).toBeVisible();
		tops.checking = await topOf(page, '#question');
		await expect(page.locator('#message'), `the answer stays in view while it is checked ${at}`).toBeVisible();
		await expect(page.locator('#message')).toHaveValue(answer);
		assert.equal(await page.locator('#message').evaluate((input) => input.readOnly), true, `the answer cannot change while it is checked ${at}`);
		await expect(page.locator('#send')).toBeDisabled();
		release();
		await expect(page.getByText('The listener follows you.')).toBeVisible();
		tops.verdict = await topOf(page, '#question');
		await expect(page.locator('#answer')).toBeHidden();
		for (const [state, top] of Object.entries(tops)) {
			assert.ok(Math.abs(top - question) <= 1, `the question holds its place ${at}: ${JSON.stringify(tops)} (${state})`);
		}
	}
});

test('a failed check gives the answer back to edit and send again', async (t) => {
	const { page } = await gauntlet(t, { grade: 'fail' });
	await page.getByRole('switch', { name: 'Voice' }).tap();
	await page.locator('#begin').tap();
	await page.locator('#message').fill(answer);
	await page.locator('#message').press('Enter');
	await expect(page.getByText('This answer could not be checked', { exact: false })).toBeVisible();
	await expect(page.locator('#message')).toBeVisible();
	await expect(page.locator('#message')).toHaveValue(answer);
	assert.equal(await page.locator('#message').evaluate((input) => input.readOnly), false);
	await expect(page.locator('#send')).toBeEnabled();
});

test('the listener is a flat ink stone that holds still while it speaks', async (t) => {
	const { page } = await gauntlet(t);
	const look = () => page.locator('#orb').evaluate((orb) => {
		const box = orb.getBoundingClientRect();
		const style = getComputedStyle(orb);
		// A change of ink (a colour) is how it speaks; anything else running on it moves it.
		const moving = orb.getAnimations().filter((motion) => !/color$/.test(motion.transitionProperty ?? ''));
		return { width: Math.round(box.width), height: Math.round(box.height), top: Math.round(box.top),
			moving: moving.map((motion) => motion.animationName ?? motion.transitionProperty), light: style.backgroundImage };
	});
	await page.locator('#begin').tap();
	await expect(page.locator('#orb')).toHaveClass(/is-speaking/);
	const speaking = await look();
	await page.getByRole('switch', { name: 'Voice' }).tap();
	await expect(page.locator('#answer')).toBeVisible();
	await page.waitForTimeout(350);
	const quiet = await look();
	assert.deepEqual(speaking.moving, [], 'nothing moves the listener while it speaks');
	assert.equal(speaking.light, 'none', 'the listener is flat ink, with no light on it');
	assert.ok(speaking.width <= 64, `the listener is a stone, not a sphere: ${speaking.width}px wide`);
	assert.deepEqual([quiet.width, quiet.height, quiet.top], [speaking.width, speaking.height, speaking.top],
		'the listener keeps its size and place when it stops speaking');
});
