import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { questionnaireFromPresentQuestion } from '../src/questionnaire.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// iPhone Safari zooms the page when a field under 16px takes focus, and the learner has to pinch back out
// (phone audit, 2026-12-12: "Type an answer on an iPhone with no zoom and nothing under the notch"). Small
// text scales the lesson to 0.86, so a field sized by the type scale fell to 13.76px. Failure cases: any
// field a learner types in measures under 16px at Small; a page leaves the notch insets at zero.
const definition = questionnaireFromPresentQuestion({
	prompt: 'Of the tiles the scanner flags, what fraction has a crack?',
	choices: ['28 out of 40', '12 out of 40'],
	reasoning: true,
});

async function openApp(t, conversation) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await webkit.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
		reducedMotion: 'reduce', serviceWorkers: 'block',
	});
	await context.addInitScript((key) => { localStorage.setItem(key, 'small'); }, appConfig.typeSizeStorageKey);
	await context.route('**/*', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin || request.method() !== 'GET') return route.abort();
		if (url.pathname === appConfig.sessionPath) {
			return route.fulfill({ json: { userId: 'small-text-inputs', aliases: [], kind: 'registered', library: true } });
		}
		if (url.pathname === appConfig.authProvidersPath) return route.fulfill({ json: { google: false, github: false } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ json: { library: curatedLibrary() } });
		if (url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) {
			const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/');
			if (rest[0] === 'map') return route.fulfill({ json: { map: null } });
			if (rest.length) return route.fulfill({ status: 404, json: {} });
			// No conversation yet shows Home with its cards.
			return route.fulfill({ json: conversation ?? { v: 1, conversationId: id, messages: [], settlements: [] } });
		}
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(origin);
	await page.waitForFunction(() => document.documentElement.dataset.typeSize === 'small');
	return page;
}

/** Every field a learner can type in that is on screen now, with its computed font size in px. */
function typedFields(page) {
	return page.evaluate(() => [...document.querySelectorAll('textarea, input, select')]
		.filter((field) => !['radio', 'checkbox', 'hidden', 'button', 'submit'].includes(field.type))
		.filter((field) => field.getClientRects().length > 0 && getComputedStyle(field).visibility !== 'hidden')
		.map((field) => ({ field: field.id || field.name || field.className, px: Number.parseFloat(getComputedStyle(field).fontSize) })));
}

function assertNoZoom(fields, where) {
	assert.ok(fields.length > 0, `${where}: found fields to measure`);
	const small = fields.filter((field) => field.px < 16);
	assert.deepEqual(small, [], `${where}: fields under 16px at Small text: ${JSON.stringify(fields)}`);
}

test('at Small text, the answer box under a question stays 16px or more', { timeout: 60_000 }, async (t) => {
	const page = await openApp(t, {
		v: 1, conversationId: 'scanner', settlements: [{ submissionId: 'q', outcome: 'completed' }],
		messages: [
			{ role: 'user', display: 'visible', submissionId: 'q', parts: [{ type: 'text', text: 'Help me with conditional probability.' }] },
			{ role: 'assistant', display: 'visible', submissionId: 'q', parts: [
				{ type: 'text', text: 'The scanner flagged 40 tiles; 28 had a crack.' }, { type: 'data-questionnaire', data: definition },
			] },
		],
	});
	await page.locator('.questionnaire-freeform-label textarea').waitFor();
	assertNoZoom(await typedFields(page), 'question');
});

test('at Small text, the Home composer and the topic field stay 16px or more', { timeout: 60_000 }, async (t) => {
	const page = await openApp(t);
	await page.locator('#message').waitFor({ state: 'attached' });
	await page.getByRole('button', { name: 'Or name your own' }).click();
	await page.locator('#message').waitFor();
	assertNoZoom(await typedFields(page), 'Home');
	await page.reload();
	await page.getByRole('list', { name: 'Questions' }).getByRole('button').first().click();
	await page.locator('#discovery-use').waitFor();
	assertNoZoom(await typedFields(page), 'topic preview');
});

/** Every element on screen that holds words of its own and computes under 12px. A screen reader's words are not on screen. */
function tinyText(page) {
	return page.evaluate(() => [...document.querySelectorAll('body *')]
		.filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
		.filter((element) => element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().width > 1)
		.map((element) => ({ text: element.textContent.trim().slice(0, 30), px: Number.parseFloat(getComputedStyle(element).fontSize) }))
		.filter(({ px }) => px < 11.99));
}

// DESIGN.md: nothing is smaller than 12px. Failure case (PR 661 review): Small shrank the 12px labels to 10.32px,
// among them the one that says the tutor gave a hint or the answer.
test('labels stay 12px or more at every text size, and Medium and Big keep theirs', { timeout: 60_000 }, async (t) => {
	const page = await openApp(t);
	const label = page.locator('.discovery-field:visible').first();
	for (const [size, px] of [['small', 12], ['medium', 12], ['big', 14.64]]) {
		await page.evaluate((next) => { document.documentElement.dataset.typeSize = next; }, size);
		assert.equal(await label.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize).toFixed(2)), px.toFixed(2), `${size}: a card's label`);
		// The help label (reveal-mark.css) in a reply's place, without a scripted conversation.
		const help = await page.evaluate(() => {
			const copy = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'reveal-copy', innerHTML: '<span class="reveal-mark">Hint</span>' }));
			const { fontSize } = getComputedStyle(copy.firstChild);
			copy.remove();
			return Number.parseFloat(fontSize).toFixed(2);
		});
		assert.equal(help, px.toFixed(2), `${size}: the help label`);
		assert.deepEqual(await tinyText(page), [], `${size}: words under 12px on Home`);
	}
});

test('every page lets the layout reach the phone edges, so the notch insets apply', async () => {
	for (const name of ['index', 'login', '404', 'gauntlet']) {
		const html = await readFile(new URL(`../src/ui/${name}.html`, import.meta.url), 'utf8');
		const viewport = html.match(/<meta name="viewport" content="([^"]*)"/)?.[1] ?? '';
		assert.match(viewport, /viewport-fit=cover/, `${name}.html viewport: ${viewport}`);
	}
});
