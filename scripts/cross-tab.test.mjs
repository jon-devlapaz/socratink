import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { startStaticServer } from './static-test-server.mjs';
import { chromium } from 'playwright';
import { listenOnFreePort } from './vite-test-server.mjs';

let server;
let browser;
let origin;

before(async () => {
	server = await startStaticServer();
	await listenOnFreePort(server);
	origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch({ headless: true });
});
after(async () => {
	await browser?.close();
	await server?.close();
});

/** One learner with two tabs on one synthetic conversation. Only one turn runs at a time. */
async function twoTabs(t, { messages = [], settlements = [] } = {}) {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	t.after(() => context.close());
	const snapshot = { v: 1, conversationId: 'synthetic', messages, settlements };
	let sequence = 0;
	let hold;
	let release = () => {};
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: 'guest-tabs-test', aliases: [], kind: 'guest' } });
		if (!url.pathname.startsWith('/api/agents/chat/')) return route.continue();
		if (route.request().method() === 'POST') {
			const running = snapshot.messages.some((m) => m.role === 'user' && !snapshot.settlements.some((s) => s.submissionId === m.submissionId));
			if (running) return route.fulfill({ status: 409, json: { error: { type: 'turn_in_progress', message: 'A reply is still running.' } } });
			const id = `s${++sequence}`;
			const text = route.request().postDataJSON().body;
			snapshot.messages.push({ id: `${id}:user`, role: 'user', display: 'visible', submissionId: id,
				parts: [{ type: 'text', text, state: 'done' }] });
			return route.fulfill({ json: { submissionId: id } });
		}
		if (url.pathname.endsWith('/events')) {
			if (hold) await hold;
			const open = snapshot.messages.find((m) => m.role === 'user' && !snapshot.settlements.some((s) => s.submissionId === m.submissionId));
			if (open) {
				snapshot.messages.push({ id: `${open.submissionId}:assistant`, role: 'assistant', display: 'visible', submissionId: open.submissionId,
					parts: [{ type: 'text', text: `Reply to ${open.parts[0].text}?`, state: 'done' }] });
				snapshot.settlements.push({ submissionId: open.submissionId, outcome: 'completed' });
			}
			return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ type: 'conversation-reset', snapshot })}\n\n` });
		}
		return route.fulfill({ json: snapshot });
	});
	const open = async () => {
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		t.after(() => assert.deepEqual(errors, []));
		await page.goto(origin);
		await page.waitForFunction(() => document.querySelector('#message')?.disabled === false);
		return page;
	};
	const tab1 = await open();
	const tab2 = await open();
	return {
		tab1, tab2,
		hold() { hold = new Promise((resolve) => { release = resolve; }); },
		release() { hold = undefined; release(); },
		async send(page, text) {
			await page.locator('#message').fill(text);
			await page.locator('.composer-send button[type="submit"]').click();
		},
		activeText: (page) => page.locator('#active-turn').innerText(),
	};
}

test('an idle tab shows a turn another tab finished, without a reload (#177)', async (t) => {
	const ui = await twoTabs(t);
	await ui.tab2.locator('#message').fill('half a thought');
	await ui.tab2.locator('#message').focus();
	await ui.send(ui.tab1, 'Why do tides happen');
	await ui.tab1.locator('#active-turn .turn.assistant').waitFor();
	await ui.tab2.waitForFunction(() => document.querySelector('#active-turn')?.innerText.includes('Reply to Why do tides happen?'), null, { timeout: 5_000 });
	const shown = await ui.activeText(ui.tab2);
	assert.equal(shown.split('Why do tides happen').length - 1, 2, 'the learner turn and the reply each show once');
	assert.equal(await ui.tab2.locator('#message').isDisabled(), false, 'the idle tab can still send');
	assert.equal(await ui.tab2.locator('#message').inputValue(), 'half a thought', 'the draft is kept');
	assert.equal(await ui.tab2.evaluate(() => document.activeElement?.id), 'message', 'typing focus is kept');
});

// Failure cases (#303): after a reload half an explanation reads as a finished answer, a question whose card never came
// says it is running, or a retry in one tab leaves the other offering to ask again.
test('a stopped reply still says so after a reload, and one retry finishes it in both tabs', async (t) => {
	const say = (submissionId, role, text, ...parts) => ({ id: `${submissionId}:${role}`, role, display: 'visible', submissionId,
		parts: [...(text ? [{ type: 'text', text, state: 'done' }] : []), ...parts] });
	const running = { type: 'dynamic-tool', toolName: 'present_question', toolCallId: 'call', state: 'input-available', input: {} };
	const ui = await twoTabs(t, {
		messages: [
			say('old1', 'user', 'What is a ball'), say('old1', 'assistant', 'Start by picturing a ball.', running),
			say('old2', 'user', 'What is a loop'), say('old2', 'assistant', 'It repeats.'),
			say('old3', 'user', 'What is recursion'), say('old3', 'assistant', 'A function that', running),
		],
		settlements: [{ submissionId: 'old1', outcome: 'failed' }, { submissionId: 'old2', outcome: 'completed' }, { submissionId: 'old3', outcome: 'aborted' }],
	});
	const again = (page) => page.getByRole('button', { name: 'Send again', exact: true });
	for (const page of [ui.tab1, ui.tab2]) {
		await again(page).waitFor();
		const shown = await ui.activeText(page);
		assert.match(shown, /What is recursion[\s\S]*Stopped[\s\S]*You stopped this reply\./);
		assert.doesNotMatch(shown, /A function that|present_question|running/i);
	}
	await ui.tab1.locator('#trail-toggle').click();
	const steps = await ui.tab1.locator('#messages .history-step').allInnerTexts();
	assert.match(steps[0], /Start by picturing a ball\.\s+This reply did not finish\./);
	assert.doesNotMatch(steps.join('\n'), /present_question|running|You stopped/i);
	assert.equal(await ui.tab1.locator('.reply-stopped').count(), 1, 'a finished step carries no notice');
	await ui.tab1.locator('#trail-toggle').click();

	await again(ui.tab1).click();
	for (const page of [ui.tab1, ui.tab2]) {
		await page.waitForFunction(() => document.querySelector('#active-turn')?.innerText.includes('Reply to What is recursion?'), null, { timeout: 5_000 });
		assert.equal(await again(page).count(), 0);
		assert.equal(await page.locator('#active-turn .turn.you').count(), 1, 'the retry shows one exchange');
		assert.doesNotMatch(await ui.activeText(page), /You stopped/);
	}
});

test('a stopped step keeps its notice when the learner writes something else', async (t) => {
	const ui = await twoTabs(t, {
		messages: [{ id: 'old:user', role: 'user', display: 'visible', submissionId: 'old', parts: [{ type: 'text', text: 'What is recursion', state: 'done' }] }],
		settlements: [{ submissionId: 'old', outcome: 'aborted' }],
	});
	await ui.send(ui.tab1, 'What is a loop');
	await ui.tab1.waitForFunction(() => document.querySelector('#active-turn')?.innerText.includes('Reply to What is a loop?'));
	await ui.tab1.locator('#trail-toggle').click();
	assert.match(await ui.tab1.locator('#messages .history-step').innerText(), /What is recursion\s+You stopped this reply\./);
	assert.equal(await ui.tab1.getByRole('button', { name: 'Send again', exact: true }).count(), 0);
});

test('a tab told "Not sent" keeps its Send again notice when the other tab finishes', async (t) => {
	const ui = await twoTabs(t);
	ui.hold();
	await ui.send(ui.tab1, 'First from tab one');
	await ui.tab1.locator('#active-turn .turn.pending').waitFor();
	await ui.send(ui.tab2, 'Second from tab two');
	await ui.tab2.getByRole('button', { name: 'Send again', exact: true }).waitFor();
	ui.release();
	await ui.tab1.locator('#active-turn .turn.assistant').waitFor();
	await ui.tab1.waitForTimeout(500);
	assert.equal(await ui.tab2.getByRole('button', { name: 'Send again', exact: true }).count(), 1);
	assert.ok(!(await ui.activeText(ui.tab1)).includes('Second from tab two'), 'tab one never shows tab two’s message');
});

/** Two tabs of one browser on a server that knows who the session cookie names. `held` is that cookie. */
async function sharedComputer(t) {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
	t.after(() => context.close());
	const server = { held: { userId: 'guest-one', kind: 'guest' }, logout: 302, calls: [] };
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname.startsWith('/api/') && (request.method() !== 'GET' || url.pathname.endsWith('/logout'))) server.calls.push(`${request.method()} ${url.pathname}`);
		if (url.pathname === '/api/session/logout') {
			if (server.logout !== 302) return route.fulfill({ status: server.logout, body: '' });
			server.held = undefined;
			return route.fulfill({ status: 302, headers: { location: '/login.html' } });
		}
		if (url.pathname === '/api/session') {
			if (request.method() === 'POST') server.held ??= { userId: 'guest-two', kind: 'guest' };
			return server.held ? route.fulfill({ json: { aliases: [], ...server.held } }) : route.fulfill({ status: 401, json: {} });
		}
		if (url.pathname === '/api/conversations') return route.fulfill({ json: { conversations: [] } });
		if (url.pathname.endsWith('/map')) return route.fulfill({ json: { map: null, off: true } });
		if (url.pathname.startsWith('/api/agents/chat/')) {
			const id = decodeURIComponent(url.pathname.slice('/api/agents/chat/'.length));
			return route.fulfill({ json: { v: 1, conversationId: id, settlements: [{ submissionId: 's1', outcome: 'completed' }],
				messages: id.startsWith('guest-one:') ? [{ id: 'm1', role: 'user', display: 'visible', submissionId: 's1',
					parts: [{ type: 'text', text: 'What the first person asked', state: 'done' }] }] : [] } });
		}
		if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} });
		return route.continue();
	});
	const open = async () => {
		const page = await context.newPage();
		page.setDefaultTimeout(15_000);
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		t.after(() => assert.deepEqual(errors, []));
		await page.goto(origin);
		await page.locator('#message:enabled').waitFor();
		return page;
	};
	const settings = async (page) => {
		await page.locator('#settings-trigger').click();
		await page.locator('#settings-dialog').waitFor();
	};
	return { server, open, settings };
}

const stored = (page) => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));

test('a guest clears their work from a shared browser: it asks once, every tab starts fresh, and nothing on the server is deleted', async (t) => {
	const { server, open, settings } = await sharedComputer(t);
	const tab1 = await open();
	const tab2 = await open();
	for (const tab of [tab1, tab2]) await tab.getByText('What the first person asked', { exact: true }).first().waitFor();
	await tab1.locator('#message').fill('half a thought');
	await tab2.locator('#message').fill('another thought');
	await tab1.evaluate(() => {
		localStorage.setItem('socratink-room-start:guest-one:room', '{"roomTitle":"Tides","canDo":"","said":"mine"}');
		localStorage.setItem('socratink-theme', 'dark');
		localStorage.setItem('socratink-type-size', 'big');
		localStorage.setItem('socratink-sound', 'on');
		localStorage.setItem('socratink-card-draft:learner-x:card', '{"words":"another learner"}');
	});
	// Kept in the other tab alone, where the first tab cannot reach it.
	await tab2.evaluate(() => sessionStorage.setItem('socratink-home-draft:guest-one', 'from Home'));

	await settings(tab1);
	const clear = tab1.locator('#forget-guest');
	assert.equal(await clear.innerText(), 'Clear my work from this browser');
	await clear.click();
	assert.equal(await tab1.locator('#forget-guest-warning').innerText(), 'You can’t get it back. Sign in first to keep it.');
	const keep = tab1.getByRole('button', { name: 'Keep my work', exact: true });
	assert.equal(await keep.evaluate((key) => key === document.activeElement), true, 'the safe key has focus');
	await keep.click();
	assert.equal(await clear.evaluate((key) => key === document.activeElement), true, 'focus goes back to the key');
	assert.deepEqual(server.calls, [], 'keeping it ends nothing');
	assert.match(await stored(tab1), /guest-one/);

	await clear.click();
	await Promise.all([tab1.waitForEvent('load'), tab2.waitForEvent('load'), tab1.locator('#forget-guest-confirm').click()]);
	for (const tab of [tab1, tab2]) {
		await tab.locator('#message:enabled').waitFor();
		assert.equal(await tab.locator('#message').inputValue(), '');
		assert.equal(await tab.locator('body').evaluate((body) => body.classList.contains('conversation-empty')), true, 'a fresh Home');
		assert.equal(await tab.getByText('What the first person asked').count(), 0);
		assert.equal(await tab.locator('#settings-dialog').count(), 0);
		const kept = await stored(tab);
		assert.doesNotMatch(kept, /guest-one|half a thought|another thought|from Home/);
		const [local] = JSON.parse(kept);
		assert.match(local['socratink-chat-conversation-id'], /^guest-two:/);
		assert.deepEqual(['theme', 'type-size', 'sound'].map((name) => local[`socratink-${name}`]), ['dark', 'big', 'on']);
		assert.equal(local['socratink-card-draft:learner-x:card'], '{"words":"another learner"}');
	}
	assert.deepEqual(server.calls, ['GET /api/session/logout', 'POST /api/session'], 'the session ends, and nothing is deleted');
});

test('a clear that the server refuses keeps the work and says so', async (t) => {
	const { server, open, settings } = await sharedComputer(t);
	server.logout = 500;
	const page = await open();
	await page.locator('#message').fill('half a thought');
	const before = await page.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
	await settings(page);
	await page.locator('#forget-guest').click();
	await page.locator('#forget-guest-confirm').click();
	assert.equal(await page.locator('#settings-dialog').getByRole('alert').innerText(), 'That did not clear. Check your connection and try again.');
	assert.equal(await page.evaluate(() => localStorage.getItem('socratink-chat-conversation-id')), before);
	assert.equal(await page.locator('#message').inputValue(), 'half a thought');
	server.logout = 302;
	await Promise.all([page.waitForEvent('load'), page.locator('#forget-guest-confirm').click()]);
	await page.locator('#message:enabled').waitFor();
	assert.doesNotMatch(await stored(page), /guest-one/);
});

test('a signed-in learner has no key to clear work, and a guest tab left from before the sign-in cannot sign them out', async (t) => {
	const { server, open, settings } = await sharedComputer(t);
	const page = await open();
	await settings(page);
	await page.locator('#forget-guest').click();
	// They sign in from another tab, which keeps the guest's work in their account.
	server.held = { userId: 'learner-x', aliases: ['guest-one'], kind: 'registered' };
	await Promise.all([page.waitForEvent('load'), page.locator('#forget-guest-confirm').click()]);
	await page.locator('#message:enabled').waitFor();
	assert.deepEqual(server.calls, [], 'their session stays');
	await settings(page);
	await page.getByRole('link', { name: 'Sign out', exact: true }).waitFor();
	assert.equal(await page.locator('#forget-guest').count(), 0);
});
