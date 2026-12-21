// Drive a launched Socratink instance as a learner, in a real browser.
// Import from a journey or an ad-hoc script run from the repository root:
//
//   import { connect } from './.claude/skills/verify-socratink/learner.mjs';
//   const { learner, model, evidence } = await connect();
//   const tab = await learner.newTab();
//   await send(tab, 'Why do tides happen?');
//
// One learner is one browser context: one guest cookie and one localStorage, so its
// tabs share the same conversation, exactly like two tabs in a learner's own browser.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { connect as tcpConnect, createServer } from 'node:net';
import { join } from 'node:path';
import { readState } from './control.mjs';
import { readProductionDeployment } from './production-deployment.mjs';

// The browser reaches the app through this loopback proxy, so a run can drop the
// learner's network, or only the reply streams (GET .../events), the way a flaky
// connection or an intermediary that closes long requests does.
const streamRequest = /^GET \/api\/agents\/chat\/[^ ]+\/events /;

async function startNetwork(target) {
	const { port: targetPort } = new URL(target);
	const sockets = new Set();
	const streams = new Set();
	let down = false;
	let streamsDown = false;
	let streamLifeMs;
	const server = createServer((client) => {
		if (down) { client.destroy(); return; }
		const upstream = tcpConnect(Number(targetPort), '127.0.0.1');
		const pair = [client, upstream];
		for (const socket of pair) {
			sockets.add(socket);
			socket.on('error', () => {});
			socket.on('close', () => { sockets.delete(socket); streams.delete(client); for (const other of pair) other.destroy(); });
		}
		// Keep-alive sockets carry several requests, so check each request line as it passes.
		client.on('data', (chunk) => {
			if (!streamRequest.test(chunk.toString('latin1', 0, 200))) return;
			if (streamsDown) { client.destroy(); return; }
			streams.add(client);
			if (streamLifeMs !== undefined) setTimeout(() => client.destroy(), streamLifeMs);
		});
		client.pipe(upstream).pipe(client);
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	return {
		origin: `http://127.0.0.1:${server.address().port}`,
		/** Cut every open connection and refuse new ones until restore(). */
		drop() { down = true; for (const socket of sockets) socket.destroy(); },
		restore() { down = false; },
		/** Cut open reply streams and refuse new ones; other requests (sending, history) still work. */
		dropStreams() { streamsDown = true; for (const socket of streams) socket.destroy(); },
		/** Let every reply stream open, then close it after `ms`, again and again. */
		closeStreamsAfter(ms) { streamLifeMs = ms; for (const socket of streams) setTimeout(() => socket.destroy(), ms); },
		restoreStreams() { streamsDown = false; streamLifeMs = undefined; },
		close() { for (const socket of sockets) socket.destroy(); return new Promise((done) => server.close(done)); },
	};
}

export async function connect({ run, production = false, viewport = { width: 1440, height: 1080 } } = {}) {
	const runId = production ? `production-${Date.now()}` : undefined;
	const state = production ? {
		runId, origin: 'https://app.socratink.ai', provider: 'gateway',
		evidenceDir: join('.cache', 'verify-socratink', 'evidence', runId),
	} : readState(run);
	const network = production ? undefined : await startNetwork(state.origin);
	const origin = network?.origin ?? state.origin;
	const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
	const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
	const model = state.modelOrigin ? {
		hold: () => fetch(`${state.modelOrigin}/control/hold`, { method: 'POST' }),
		release: () => fetch(`${state.modelOrigin}/control/release`, { method: 'POST' }),
		calls: () => fetch(`${state.modelOrigin}/control/calls`).then((r) => r.json()),
		/** The next `n` room grade calls fail, as a provider error does. */
		failGrades: (n) => fetch(`${state.modelOrigin}/control/fail-grades?n=${n}`, { method: 'POST' }),
		resetFailGrades: () => fetch(`${state.modelOrigin}/control/fail-grades?reset=1`, { method: 'POST' }),
	} : undefined;
	const learners = [];
	async function newLearner(options = {}) {
		const context = await browser.newContext({ viewport, ...options });
		// Keep the run offline from third parties (analytics, fonts CDNs); the app itself is untouched.
		await context.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
		const tabs = [];
		const learner = {
			context, tabs,
			async newTab() {
				const page = await context.newPage();
				page.setDefaultTimeout(20_000);
				page.errors = [];
				page.streams = [];
				page.on('pageerror', (error) => page.errors.push(error.message));
				page.on('request', (request) => {
					if (new URL(request.url()).pathname.endsWith('/events')) page.streams.push(Date.now());
				});
				tabs.push(page);
				await page.goto(origin);
				if (!production) await page.locator('#message[placeholder]:enabled').waitFor();
				return page;
			},
		};
		learners.push(learner);
		return learner;
	}
	const learner = await newLearner();
	const evidenceDir = state.evidenceDir;
	return {
		state, origin, browser, model, network, learner, newLearner,
		evidence(feature, file) {
			mkdirSync(join(evidenceDir, feature), { recursive: true });
			return join(evidenceDir, feature, file);
		},
		async close() { await browser.close(); await network?.close(); },
	};
}

/** Type a message and press Send, the way a learner does. */
export async function send(page, text) {
	await page.locator('#message').fill(text);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
}

/**
 * Hold the scripted model, do what sends the message, and wait until the pending reply shows streamed words. A scripted
 * reply streams in well under a second (about 0.4 s in a room), so a wait for that state without a hold can miss it and
 * time out: composer-rest failed this way in CI three times. The reply stays held after its first words until
 * model.release(). Journeys never wait on the streaming state any other way (journeys-guard.test.mjs).
 */
export async function holdStream(page, model, sendMessage) {
	if (!model) throw new Error('holdStream needs the scripted provider, which can hold a reply mid-stream.');
	await model.hold();
	await sendMessage();
	await page.locator('#active-turn .turn.pending .turn-markdown').filter({ hasText: /\S/ }).waitFor();
}

/** Wait for a settled tutor reply. Pass the submitted learner text to match its reply. */
export async function waitForReply(page, { after, timeout = 60_000 } = {}) {
	const settled = await page.waitForFunction((submitted) => {
		const turns = [...document.querySelectorAll('#active-turn .turn')];
		const reply = turns.at(-1);
		const learner = turns.at(-2);
		if (!reply?.matches('.assistant') || turns.some(turn => turn.matches('.pending'))) return;
		if (submitted && !(learner?.matches('.you') && learner.innerText.includes(submitted))) return;
		return reply.innerText;
	}, after, { timeout });
	try {
		return await settled.jsonValue();
	} finally {
		await settled.dispose();
	}
}

/** Pixels between the bottom of the last visible turn and the top of the composer. */
export function composerGap(page) {
	return page.evaluate(() => {
		const turns = [...document.querySelectorAll('#active-turn > *')].filter((node) => node.getBoundingClientRect().height > 0);
		const last = turns.at(-1)?.getBoundingClientRect();
		const composer = document.querySelector('.composer-shell')?.getBoundingClientRect();
		return last && composer ? Math.round(composer.top - last.bottom) : null;
	});
}

/** Record the last turn's bottom edge on every animation frame, to catch jumps. */
export async function trackLastTurn(page) {
	await page.evaluate(() => {
		window.__turnBottoms = [];
		const tick = () => {
			const turns = [...document.querySelectorAll('#active-turn > *')].filter((node) => node.getBoundingClientRect().height > 0);
			const bottom = turns.at(-1)?.getBoundingClientRect().bottom;
			if (bottom !== undefined) window.__turnBottoms.push({ t: performance.now(), bottom: Math.round(bottom),
				pending: Boolean(document.querySelector('#active-turn .turn.pending')) });
			window.__turnFrame = requestAnimationFrame(tick);
		};
		tick();
	});
	return async () => page.evaluate(() => { cancelAnimationFrame(window.__turnFrame); return window.__turnBottoms; });
}

/**
 * Tab through every control inside `scope` and return the ones keyboard focus does not change on screen:
 * each is shot focused and again blurred, and identical pixels mean no cue (WCAG 2.4.7). A new control left
 * off the focus underline lists in styles.css shows up here (My maps dogfood, 2026-12-08).
 */
export async function controlsWithoutFocusCue(page, scope) {
	const controls = page.locator(`${scope} :is(a[href], button, input, [tabindex="0"]):visible:not(:disabled)`);
	const missing = [];
	for (const control of await controls.all()) {
		await page.keyboard.press('Shift'); // a key press makes the next focus keyboard focus
		const focusable = await control.evaluate((node) => { node.focus(); node.scrollIntoView({ block: 'nearest' }); return document.activeElement === node; });
		if (!focusable) continue; // inert behind a dialog, for one
		assert.equal(await control.evaluate((node) => node.matches(':focus-visible')), true, 'keyboard focus reached the control');
		await page.waitForTimeout(250); // cues may ease in
		const box = await control.boundingBox();
		const clip = { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 10), width: box.width + 20, height: box.height + 20 };
		const focused = await page.screenshot({ clip, animations: 'disabled' });
		await control.blur();
		await page.waitForTimeout(250);
		if (focused.equals(await page.screenshot({ clip, animations: 'disabled' }))) {
			missing.push((await control.getAttribute('aria-label')) ?? (await control.innerText()).replace(/\s+/g, ' ').trim());
		}
	}
	return missing;
}

/** The picked room's state on the map page ("You are here", "Ready to check", "Open door"…). It shows once: on the
 * room's pinned key when it has one, else over its name (final dogfood of the map cards, 2026-12-15). Journeys read it
 * here, not from one of the two places: four of them broke when it moved. */
export function roomState(dialog) {
	return dialog.locator('.skill-map-bar-state, .skill-map-kicker').first().textContent();
}

/** Opens a room's back as a sheet over the map card (paper map card, PR 599: a tapped room lifts its sheet, and the
 * band's key puts it back; the card under an open sheet takes no taps). With a name, picks that room from the drawing; without one, the room the page picked. Journeys
 * that read a room's facts (Answers, Next check, Your words here) call this first: those live on the room's back now. */
export async function roomBack(dialog, name) {
	const face = dialog.locator('#skill-map-face');
	if (name === undefined && await dialog.locator('.skill-map-details').count()) return;
	const sheet = dialog.locator('.skill-map-sheet');
	if (await sheet.count()) {
		await face.click();
		await sheet.waitFor({ state: 'detached' });
	}
	// The card may lie on All rooms, so at most two turns reach the drawing.
	const graph = dialog.locator('.skill-map-graph');
	for (let turns = 0; turns < 2 && !(await graph.count()); turns += 1) await face.click();
	await graph.waitFor();
	const stone = name === undefined ? dialog.locator('.skill-map-graph button[aria-pressed="true"]')
		: dialog.locator('.skill-map-graph button', { hasText: name instanceof RegExp ? name : new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first();
	await stone.click();
	await dialog.locator('.skill-map-details').waitFor();
	await cardSettled(dialog);
}

/** Waits for the map card's turn to end, and for a room's sheet to lie at rest on it. The new face deals in with a fade
 * (260ms, 180ms with reduced motion), and a contrast check part-way through it measures muted text at part opacity:
 * #575653 at 0.78 read as #7c7a75 on the paper, 4.17:1 (CI 2026-12-17). Waits on the cards' own animations, and on the
 * sheet's spring putting off its transform, not a timer. */
export async function cardSettled(dialog) {
	await dialog.locator('.skill-map-card').evaluateAll((cards) => Promise.all(cards.flatMap((card) => card.getAnimations().map((animation) => animation.finished))));
	await dialog.page().waitForFunction(() => !document.querySelector('.skill-map-sheet')?.style.transform);
}

/** Snapshot of what the learner sees in a tab, for result files. */
export function view(page) {
	return page.evaluate(() => ({
		activeTurn: document.querySelector('#active-turn')?.innerText.replace(/\s+/g, ' ').trim(),
		pending: Boolean(document.querySelector('#active-turn .turn.pending')),
		composerLocked: document.querySelector('#message')?.disabled,
		placeholder: document.querySelector('#message')?.placeholder,
	}));
}

/**
 * Run one journey: connect, run `body`, save evidence/<feature>/result.json, close.
 * `body` gets the connect() result plus `record(key, value)` and `shot(page, name)`.
 * Exits 1 when an assertion fails; the failure is saved in result.json too.
 */
export async function journey(feature, body, options) {
	const session = await connect(options);
	const result = { feature, run: session.state.runId, provider: session.state.provider, builtFrom: session.state.commit,
		...(options?.production && { origin: session.origin }),
		startedAt: new Date().toISOString(), observed: {}, screenshots: [] };
	const record = (key, value) => { result.observed[key] = value; };
	const shot = async (page, name) => {
		const path = session.evidence(feature, `${name}.png`);
		await page.screenshot({ path });
		result.screenshots.push(path);
	};
	try {
		const deployment = options?.production ? readProductionDeployment() : undefined;
		await body({ ...session, record, shot });
		const errors = session.learner.tabs.flatMap((tab) => tab.errors);
		if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`);
		if (deployment) {
			assert.deepEqual(readProductionDeployment(), deployment, 'Production changed during the guest check.');
			Object.assign(result, deployment);
		}
		result.passed = true;
	} catch (error) {
		result.passed = false;
		result.failure = error.stack ?? String(error);
		for (const [index, tab] of session.learner.tabs.entries()) await shot(tab, `failure-tab-${index + 1}`).catch(() => {});
		process.exitCode = 1;
	} finally {
		await session.model?.release();
		await session.model?.resetFailGrades();
		await session.close();
		writeFileSync(session.evidence(feature, 'result.json'), JSON.stringify(result, null, '\t'));
		console.log(`${result.passed ? 'PASS' : 'FAIL'} ${feature}: ${session.evidence(feature, 'result.json')}`);
		if (!result.passed) console.error(result.failure);
	}
}
