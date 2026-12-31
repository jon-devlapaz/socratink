import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { appConfig } from '../src/config/app.config.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { pageMap } from './page-room-fixture.mjs';
import { startStaticServer } from './static-test-server.mjs';

// Dogfood, 2026-12-24: on a phone, a page room's ending kept the learner's own answer at the top, so "Open your map" sat
// behind the answer box. Failure case: the learner has to scroll to find the way on.
const userId = 'page-room-ending-test';
const answer = 'Water crosses the membrane both ways all the time. On the side with more salt dissolved in it, the salt particles cling to some of the water, so fewer water molecules are free to cross back from that side. So that side gets more water than it sends back, and the water ends up moving toward it. Nothing pumps it. The same thing makes a salted cucumber leave a pool of water on the plate, and salted meat keeps because bacteria on it dry out.';
const ending = 'That was the last written question for now. I\'m still here. Ask me about this room. Your replies here won\'t be graded.';
const feedback = 'That holds. Fewer water molecules are free to cross back, which is the idea in the line on your page.';

/** The app on a phone. `messages` is the settled chat it opens on. `grade()` lets the map say when the check opens, as the
 * judge does after the reply. A sent message is answered by `stream(text)`, the reply so far, then `settle(text)`. */
async function openChat(t, { kind, map = pageMap(), messages, graded = true, held, lastAnswer, marks = ['first'], keep }) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	browser = await chromium.launch();
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true, serviceWorkers: 'block' });
	const at = new Date(Date.now() + 24 * 3_600_000).toISOString();
	const settlements = [{ submissionId: 's1', outcome: 'completed' }];
	let sent, streamed = '';
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== server.origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'map/keep') {
			const { lost } = keep;
			if (lost !== 'before') keep.kept = new Date().toISOString();
			return lost ? route.abort() : route.fulfill({ json: { kept: keep.kept } });
		}
		if (rest.join('/') === 'map') {
			await held;
			if (keep && !keep.kept) return route.fulfill({ json: { map: null, unkept: true } });
			const view = mapView(map, []);
			const rooms = view.rooms.map((room, index) => index ? { ...room, here: false } : { ...room, here: true, ...(graded && { nextCheckAt: at, lastTried: new Date().toISOString().slice(0, 16) }) });
			return route.fulfill({ json: { map: { ...view, id, rooms: lastAnswer ? rooms.map((room) => ({ ...room, marks, visited: true, helped: marks.at(-1) !== 'own', ...(marks.at(-1) === 'own' && { toClear: { ...room.toClear, answersLeft: 2 } }) })) : rooms }, ...(lastAnswer && { lastAnswer }) } });
		}
		const snapshot = { v: 1, conversationId: id, settlements, messages };
		if (route.request().method() === 'POST' && !rest.length) {
			sent = say('user', route.request().postDataJSON().body, 's2');
			return route.fulfill({ status: 202, json: { submissionId: 's2' } });
		}
		if (rest.join('/') === 'events') {
			// Each connection sends the reply so far and closes; the app connects again for the rest.
			const frames = [{ type: 'conversation-reset', snapshot: settlements.length > 1 ? snapshot : { ...snapshot, messages: [...messages, sent] } },
				...(streamed ? [{ type: 'message-started', messageId: 'r2', submissionId: 's2' }, { type: 'message-delta', messageId: 'r2', kind: 'text', delta: streamed }] : [])];
			return route.fulfill({ contentType: 'text/event-stream', body: frames.map((frame) => `data: ${JSON.stringify({ ...frame, conversationId: id })}\n\n`).join('') });
		}
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		return route.fulfill({ json: snapshot });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(server.origin);
	return { page, grade: () => { graded = true; },
		async stream(text) {
			streamed = text;
			await page.waitForFunction((end) => document.querySelector('#active-turn > .turn.pending')?.textContent.includes(end), text.slice(-12));
			await page.waitForTimeout(100);
		},
		async settle(text, metadata) {
			messages.push(sent, { ...say('assistant', text, 's2'), ...(metadata && { metadata }) });
			settlements.push({ submissionId: 's2', outcome: 'completed' });
			await page.locator('#active-turn > .turn.pending').waitFor({ state: 'detached' });
			await page.waitForTimeout(200);
		} };
}

const say = (role, text, submissionId = 's1') => ({ role, display: 'visible', submissionId, parts: [{ type: 'text', text, state: 'done' }] });
const ended = (reply) => [say('user', answer), say('assistant', `${reply}\n\n${ending}`)];

function measure(page) {
	return page.evaluate(() => {
		const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
		const scroller = document.querySelector('.active-scroll');
		const view = box('.active-scroll');
		return { view: { top: view.top, bottom: view.bottom }, key: box('#room-done-map')?.bottom, reply: [...document.querySelectorAll('#active-turn > .turn:is(.assistant, .pending)')].at(-1).getBoundingClientRect().top,
			scrolled: scroller.scrollTop, left: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop, over: scroller.scrollHeight - scroller.clientHeight };
	});
}

/** A chat that just ended its room, whose map comes after the chat is shown. */
async function openEnding(t, { kind, map, reply = feedback }) {
	let release;
	const held = new Promise((done) => { release = done; });
	const { page } = await openChat(t, { kind, map, messages: ended(reply), held });
	await page.getByText('That was the last written question for now.').waitFor();
	release();
	await page.locator('#room-done-map').waitFor({ state: 'attached' });
	await page.waitForTimeout(400);
	return measure(page);
}

for (const kind of ['guest', 'registered']) {
	test(`the ending of a page room shows the map key without scrolling (${kind})`, async (t) => {
		const at = await openEnding(t, { kind });
		assert.ok(at.key <= at.view.bottom, `the key ends at ${at.key}, the view at ${at.view.bottom}`);
		assert.ok(at.reply >= at.view.top, 'the reply is read from its start');
	});
}

test('a reply longer than the view keeps its first line in view', async (t) => {
	const at = await openEnding(t, { kind: 'guest', reply: Array(6).fill(answer).join('\n\n') });
	assert.ok(at.reply >= at.view.top, `the reply starts at ${at.reply}, the view at ${at.view.top}`);
	assert.ok(at.reply - at.view.top < 60, 'and it starts at the top of the view');
});

test('the ending of any other room lands on the learner\'s answer, as it always has', async (t) => {
	const at = await openEnding(t, { kind: 'guest', map: curatedById('recursion').map, reply: `${feedback}\n\n${answer}` });
	assert.ok(at.over > 48, `the chat is ${at.over}px taller than the view, so there is somewhere to scroll`);
	assert.equal(at.scrolled, 0);
});

/** A finger on the transcript: down the page for a positive `by`. */
async function drag(page, by) {
	const cdp = await page.context().newCDPSession(page);
	const { view, scrolled } = await measure(page);
	const y = (view.top + view.bottom) / 2;
	// Chrome on the check machine takes no finger unless it is told the screen has one.
	await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
	// A busy machine can drop a made-up gesture, so the finger tries again until the page has moved.
	for (let tries = 0; tries < 3; tries++) {
		await cdp.send('Input.synthesizeScrollGesture', { x: 195, y, yDistance: -by, gestureSourceType: 'touch', preventFling: true });
		await page.waitForTimeout(200);
		if ((await measure(page)).scrolled !== scrolled) return;
	}
	// Where no made-up finger lands at all, the learner moves the same distance with a wheel.
	await page.mouse.move(195, y);
	await page.mouse.wheel(0, by);
	await page.waitForTimeout(200);
}
/** Waits for the scroll to end: a wheel eases in over a few hundred ms. */
async function still(page) {
	for (let last, now = await measure(page); last !== now.scrolled; now = await measure(page)) {
		last = now.scrolled;
		await page.waitForTimeout(150);
	}
}
async function wheel(page, by) {
	const { view } = await measure(page);
	await page.mouse.move(195, (view.top + view.bottom) / 2);
	await page.mouse.wheel(0, by);
	await page.waitForTimeout(200);
}
const more = 'You also said nothing pumps the water, and that is right. It crosses on its own, both ways, and only the balance shifts.';
const tall = Array(6).fill(answer).join('\n\n');

// Review, 2026-12-24: the check line and the guest line come after the grade. The view landed again for a learner who had
// already scrolled. Failure case: the learner is reading, and the page moves under them.
for (const [name, reply, move] of [
	['wheeled to the end of a long reply', tall, (page) => wheel(page, 5000)],
	['pressed Jump to latest', tall, (page) => page.locator('#jump-latest').click()],
	['dragged up a little from the end of a short reply', `${feedback}\n\n${feedback}`, (page) => drag(page, -30)],
]) {
	test(`the check line does not move a learner who ${name}`, async (t) => {
		const { page, grade } = await openChat(t, { kind: 'guest', messages: ended(reply), graded: false });
		await page.locator('#room-done-map').waitFor({ state: 'attached' });
		await page.waitForTimeout(200);
		const landed = await measure(page);
		await move(page);
		await still(page);
		const before = await measure(page);
		assert.ok(Math.abs(before.scrolled - landed.scrolled) > 5, `the learner moved from ${landed.scrolled} to ${before.scrolled}`);
		grade();
		await page.locator('.turn-room-guest').waitFor({ state: 'attached' });
		await page.waitForTimeout(200);
		const after = await measure(page);
		assert.ok(Math.abs(after.reply - before.reply) <= 1, `the reply went from ${before.reply} to ${after.reply}`);
	});
}

test('the check line lands the ending again for a learner who has not moved', async (t) => {
	const { page, grade } = await openChat(t, { kind: 'guest', messages: ended(feedback), graded: false });
	await page.locator('#room-done-map').waitFor({ state: 'attached' });
	grade();
	await page.locator('.turn-room-guest').waitFor({ state: 'attached' });
	await page.waitForTimeout(200);
	const at = await measure(page);
	assert.ok(at.key <= at.view.bottom, `the key ends at ${at.key}, the view at ${at.view.bottom}`);
});

// Jon's first real chat, 2026-12-30: "the map button... it keeps popping up". The ending's lines came again under every later reply
// (since the browser walk of 2026-12-25). They are said once; the map strip, always there, keeps saying when the room comes back.
test('the ending says the check time and offers the map once, and the map strip keeps both', async (t) => {
	const { page, stream, settle } = await openChat(t, { kind: 'guest', messages: ended(feedback), lastAnswer: { roomId: 'page-1', submissionId: 's1' } });
	const label = page.locator('.map-strip-news');
	const foot = page.locator('#active-turn :is(.turn-room-check, #room-done-map, .turn-room-guest)');
	const strip = async (when) => {
		assert.equal(await label.textContent(), 'First answer saved. Comes back tomorrow.', when);
		assert.ok(await page.locator('.map-strip').isVisible(), when);
	};
	await label.waitFor({ state: 'attached' });
	await page.locator('.turn-room-check').waitFor({ state: 'attached' });
	assert.match(await page.locator('.turn-room-check').textContent(), / · Not cleared yet\. Check from memory tomorrow at .+, on Home\.$/u);
	await page.waitForTimeout(200);
	const at = await measure(page);
	assert.ok(at.key <= at.view.bottom, `the key ends at ${at.key}, the view at ${at.view.bottom}`);
	await strip('a reopened chat');
	await page.locator('#message:enabled').fill('thanks');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await stream('You are welcome.');
	assert.equal(await foot.count(), 0, 'while the reply runs');
	assert.equal(await page.locator('#active-turn > .turn:empty').evaluate((turn) => turn.getClientRects().length), 0, 'nothing to keep leaves no gap');
	await strip('while the reply runs');
	await settle('You are welcome.');
	await page.locator('#message:enabled').waitFor();
	await page.waitForTimeout(200);
	assert.equal(await foot.count(), 0, 'after the reply');
	await strip('after the reply');
	await page.reload();
	await label.waitFor({ state: 'attached' });
	await page.getByText('You are welcome.').waitFor();
	await page.waitForTimeout(200);
	assert.equal(await foot.count(), 0, 'after a reload');
	await strip('after a reload');
	await page.locator('.map-strip').click();
	await page.locator('#skill-map-dialog').waitFor({ state: 'visible' });
});

// The line a pass earns adds to the ending on a phone. Failure case: it pushes "Open your map" behind the answer box.
for (const kind of ['guest', 'registered']) {
	test(`the ending of a passed later check says what it earned and still shows the map key (${kind})`, async (t) => {
		const { page } = await openChat(t, { kind, messages: ended(feedback), lastAnswer: { roomId: 'page-1', submissionId: 's1' }, marks: ['first', 'own'] });
		const earned = page.locator('.turn-room-earned');
		await earned.waitFor({ state: 'attached' });
		assert.equal(await earned.textContent(), 'Right on your own. 2 more checks like this clear this room.');
		await page.waitForTimeout(400);
		const at = await measure(page);
		assert.ok(at.key <= at.view.bottom, `the key ends at ${at.key}, the view at ${at.view.bottom}`);
		assert.ok(at.reply >= at.view.top, 'the reply is read from its start');
	});
}

// Browser review, 2026-12-25: after a passed check, a wrong ungraded message got "Right on your own." right under its reply.
test('what a pass earned is never said under a later reply', async (t) => {
	const { page, stream, settle } = await openChat(t, { kind: 'guest', messages: ended(feedback), lastAnswer: { roomId: 'page-1', submissionId: 's1' }, marks: ['first', 'own'] });
	const earned = page.locator('.turn-room-earned');
	await earned.waitFor({ state: 'attached' });
	await page.locator('#message:enabled').fill('the wall pushes bananas');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await stream('Take it one step at a time.');
	assert.equal(await earned.count(), 0, 'while the reply runs');
	await settle('Take it one step at a time.');
	await page.locator('#message:enabled').waitFor();
	await page.waitForTimeout(200);
	assert.equal(await earned.count(), 0, 'after the reply');
	await page.reload();
	await page.locator('.map-strip-news').waitFor({ state: 'attached' });
	await page.getByText('Take it one step at a time.').waitFor();
	assert.equal(await earned.count(), 0, 'after a reload');
});

test('a pass from another chat earns this chat\'s ending no line', async (t) => {
	const { page } = await openChat(t, { kind: 'guest', messages: ended(feedback), lastAnswer: { roomId: 'page-1', submissionId: 's0' }, marks: ['first', 'own'] });
	await page.locator('.turn-room-check').waitFor({ state: 'attached' });
	await page.waitForTimeout(400);
	assert.equal(await page.locator('.turn-room-earned').count(), 0);
});

/** Sends an answer that, with the reply streamed so far, is well taller than the view. */
async function liveReply(t) {
	const chat = await openChat(t, { kind: 'guest', messages: [say('user', 'Salt pulls water.'), say('assistant', 'What does the salt do to the water?')], graded: false });
	const { page } = chat;
	await page.locator('#message:enabled').waitFor();
	await page.waitForTimeout(300);
	await page.locator('#message').fill(`${answer}\n\n${answer}`);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await chat.stream(feedback);
	await chat.stream(`${feedback}\n\n${more}`);
	const at = await measure(page);
	assert.ok(at.left > 48, `${at.left}px of the streaming reply is below the view`);
	return { ...chat, finish: () => chat.settle(`${feedback}\n\n${more}\n\n${ending}`) };
}

test('a live ending taller than the view with its answer shows the map key', async (t) => {
	const { page, finish } = await liveReply(t);
	await finish();
	const at = await measure(page);
	assert.ok(at.key <= at.view.bottom, `the key ends at ${at.key}, the view at ${at.view.bottom}`);
	assert.ok(at.reply >= at.view.top, 'the reply is read from its start');
});

for (const [name, move] of [
	['scrolled a little', (page) => wheel(page, 20)],
	['scrolled to the end', (page) => wheel(page, 5000)],
	['pressed Jump to latest', (page) => page.locator('#jump-latest').click()],
]) {
	test(`a live ending stays where the learner put it: ${name}`, async (t) => {
		const { page, stream, finish } = await liveReply(t);
		const landed = await measure(page);
		await move(page);
		await still(page);
		const before = await measure(page);
		assert.ok(before.scrolled - landed.scrolled > 5, `the learner moved from ${landed.scrolled} to ${before.scrolled}`);
		await stream(`${feedback}\n\n${more}\n\nThat was the`);
		const streaming = await measure(page);
		assert.ok(Math.abs(streaming.reply - before.reply) <= 1, `while streaming the reply went from ${before.reply} to ${streaming.reply}`);
		await finish();
		const after = await measure(page);
		assert.ok(Math.abs(after.reply - before.reply) <= 1, `the reply went from ${before.reply} to ${after.reply}`);
	});
}

// Jon, 2026-12-29: nothing the learner did not agree to. Failure case: the goal is on the map before they press, or the page says that a press
// worked, or did nothing, without knowing which.
test('the ending of a goal not on the map offers to keep it, in view, and says when it is there', async (t) => {
	const { page } = await openChat(t, { kind: 'registered', messages: ended(feedback), keep: {} });
	const offer = page.getByRole('button', { name: 'Keep this on my map' });
	await offer.waitFor();
	await page.waitForTimeout(400);
	assert.ok((await offer.boundingBox()).y + 44 <= (await measure(page)).view.bottom, 'the offer shows without a scroll');
	assert.equal(await page.locator('#room-done-map').count(), 0, 'no map yet');
	await offer.press('Enter');
	const said = page.getByText('On your map.', { exact: true });
	await said.waitFor();
	await page.locator('#room-done-map').waitFor();
	assert.equal(await said.evaluate((words) => words === document.activeElement), true, 'the focus stays on the line');
	assert.equal(await offer.count(), 0, 'not asked again');
});

// The later replies lost the ending's lines (Jon, 2026-12-30), but nothing else can keep the goal, so that offer goes on.
test('a goal not kept at the ending can still be kept while a later reply runs', async (t) => {
	const { page, stream, settle } = await openChat(t, { kind: 'registered', messages: ended(feedback), keep: {} });
	const offer = page.getByRole('button', { name: 'Keep this on my map' });
	await offer.waitFor();
	await page.locator('#message:enabled').fill('thanks');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await stream('You are welcome.');
	assert.equal(await offer.count(), 1, 'while the reply runs');
	await offer.click();
	await page.getByText('On your map.', { exact: true }).waitFor();
	await settle('You are welcome.');
	assert.equal(await offer.count(), 0, 'not asked again');
	assert.equal(await page.locator('#room-done-map').count(), 0);
});

test('a goal not kept while a later reply ran can be kept once it is there', async (t) => {
	const { page, stream, settle } = await openChat(t, { kind: 'registered', messages: ended(feedback), keep: {} });
	const offer = page.getByRole('button', { name: 'Keep this on my map' });
	await offer.waitFor();
	await page.locator('#message:enabled').fill('thanks');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await stream('You are welcome.');
	await settle('You are welcome.');
	await offer.click();
	await page.getByText('On your map.', { exact: true }).waitFor();
});

// Live walk with the real tutor, 2026-12-29: after a reply that fills a phone, the line that says so came under two new ones, out of view.
for (const [where, reach] of [
	['at the end', (page) => wheel(page, 5000)],
	// Astra's first read of PR 759: the learner stops as soon as the whole button shows, and the map then takes 46px off the top of the view.
	['as soon as the button shows', (page) => page.evaluate(() => {
		const scroller = document.querySelector('.active-scroll');
		scroller.scrollTop += document.querySelector('.keep-on-map > button').getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 4;
	})],
]) test(`after a long reply the words that it is on the map can be read: pressed ${where}`, async (t) => {
	const { page } = await openChat(t, { kind: 'guest', messages: ended(`${feedback}\n\n${more}`), keep: {} });
	const offer = page.getByRole('button', { name: 'Keep this on my map' });
	await offer.waitFor();
	await page.waitForTimeout(400);
	await reach(page);
	await page.waitForTimeout(200);
	await offer.click();
	const said = page.getByText('On your map.', { exact: true });
	await said.waitFor();
	await page.locator('#room-done-map').waitFor({ state: 'attached' });
	await page.waitForTimeout(400);
	const box = await said.boundingBox();
	const { view } = await measure(page);
	assert.ok(box.y >= view.top && box.y + box.height <= view.bottom, `the words stand at ${box.y}, the view from ${view.top} to ${view.bottom}`);
});

test('a press whose answer was lost shows what is stored: kept, or still not', async (t) => {
	const keep = { lost: 'before' };
	const { page } = await openChat(t, { kind: 'registered', messages: ended(feedback), keep });
	const offer = page.getByRole('button', { name: 'Keep this on my map' });
	await offer.click();
	await page.getByRole('alert').filter({ hasText: 'Couldn’t tell if that went through.' }).waitFor();
	keep.lost = 'after';
	await offer.click();
	await page.getByText('On your map.', { exact: true }).waitFor();
	assert.equal(await page.getByRole('alert').filter({ hasText: 'Couldn’t tell' }).count(), 0);
});

// Review of PR 769: the notice has to come with the live reply, not only after a reload.
test('a live reply to a goal with no line on the page says that the chat has no question to keep', async (t) => {
	const { page, stream, settle } = await openChat(t, { kind: 'guest', messages: [say('user', 'Hello'), say('assistant', 'What would you like to understand?')], keep: {} });
	await page.locator('#message').fill('Explain osmosis');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	const reply = 'What do you think happens to a cell in fresh water?';
	await stream(reply);
	const notice = page.getByText('won\u2019t end with a question to keep');
	assert.equal(await notice.count(), 0);
	await settle(reply, { noLine: true });
	await notice.waitFor();
});
