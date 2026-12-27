import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { appConfig } from '../src/config/app.config.ts';
import { guestCardGrace, guestTurnLimit } from '../src/config/guest-turns.ts';
import { cardMarks, expect, homeHeading, openApp, shelfBooks, userId } from './home-browser.mjs';

// Begin, Home with the library, with and without a next step (discovery.tsx, begin.css), in a real browser with the server's routes scripted. Failure cases:
// the composer is not real or not in view; the shelf opens nothing,
// or leaves out a map; Back strands the learner; the old question cards come back (Jon, 2026-12-27); the page scrolls sideways on a phone;
// words typed on Home are lost when a room is begun from it; a learner whose map list failed gets no way on.

test('Begin gives a fresh guest a real composer, a shelf and a way back to their words', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	const field = page.locator('#message');
	const heading = page.getByRole('heading', { name: 'What would you like to understand?' });
	await expect(heading).toBeVisible({ timeout: 3000 });
	await expect(field).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Try an example' })).toHaveCount(0);
	await field.fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(page.getByRole('heading', { name: /calling itself/ })).toBeVisible();
	await page.goBack();
	await expect(heading).toBeVisible();
	await expect(field).toHaveValue('Why do tides happen?');
	assert.equal(posts.length, 0);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(heading).toBeHidden();
	assert.deepEqual(posts.map((post) => post.body.body), ['Why do tides happen?']);
});

test('words typed on Home wait there: a room begun from Home leaves them, and the logo brings them back', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.locator('#message').fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('');
	await page.locator('#home-trigger').click();
	await expect(page.getByRole('heading', { name: 'What would you like to understand?' })).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('Why do tides happen?');
});

const recursionMap = { id: `${userId}:curated-recursion`, title: 'Recursion', library: 'recursion', cleared: 0, rooms: 1, lastActiveAt: '2026-12-13T09:00:00.000Z',
	due: [{ id: 'a', title: 'Base case', at: '2026-12-10T09:00:00.000Z' }], shape: { rooms: [{ id: 'a', state: 'open', goal: true, due: true }], doors: [] } };

test('Begin never scrolls sideways on a phone: the shelf scrolls, the page does not', async (t) => {
	for (const [width, start] of [[320, { fresh: true }], [375, { fresh: true }], [390, { fresh: true }], [320, { maps: [recursionMap] }]]) {
		const { page } = await openApp(t, { ...start, viewport: { width, height: 740 } });
		await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
		const overflow = await page.evaluate(() => [document.documentElement, document.body, document.querySelector('.conversation-layout'), document.querySelector('.app-canvas')]
			.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth));
		assert.ok(overflow.every((px) => px <= 0), `${width}px: the page scrolls sideways by ${overflow.join(', ')}px`);
	}
});

const everyBook = curatedLibrary().map((topic) => topic.topic);

// Jon, 2026-12-27: "remove all of the cards like that... Our North Star ui is the first encounter". The question cards
// stood behind See all, under the learner's next step, and wherever the map list was slow or failed.
for (const [who, options, books] of [
	['a guest with no maps', { guest: true, maps: [] }, everyBook],
	['a signed-in learner with no maps', { maps: [] }, everyBook],
	['a learner whose map list fails', { mapsFail: true }, everyBook],
	['a learner whose map list is slow', { late: { maps: 6_000 } }, everyBook],
	['a learner with a library map', { maps: [recursionMap] }, everyBook.filter((topic) => topic !== 'Recursion')],
	['a learner with every library map', { maps: curatedLibrary().map((topic) => ({ ...recursionMap, id: `${userId}:curated-${topic.id}`, library: topic.id })) }, everyBook],
]) {
	test(`Home for ${who} is the writing box and the shelf, with no question cards`, async (t) => {
		const { page, posts } = await openApp(t, options);
		await expect(homeHeading(page)).toBeVisible();
		assert.deepEqual(await shelfBooks(page).locator('b').allTextContents(), books);
		assert.equal(await page.locator('.home-next').count(), (options.maps ?? []).length ? 1 : 0);
		assert.equal(await page.getByText('Pick one. Socratink asks').count(), 0);
		assert.equal(await page.getByRole('button', { name: /^(See all|Next card|Or name your own)$/ }).count(), 0);
		await page.locator('#message').fill('Why do tides happen?');
		await page.getByRole('button', { name: 'Send message', exact: true }).click();
		await expect(homeHeading(page)).toBeHidden();
		assert.deepEqual(posts.map((post) => post.body.body), ['Why do tides happen?']);
	});
}

test('on a wide screen every book stands on the shelf with nothing to scroll', async (t) => {
	for (const width of [768, 1440]) {
		const { page } = await openApp(t, { maps: [], viewport: { width, height: 900 } });
		await expect(homeHeading(page)).toBeVisible();
		for (const book of await shelfBooks(page).all()) await expect(book).toBeInViewport({ ratio: 1 });
		assert.ok(await page.locator('.begin-books').evaluate((row) => row.scrollWidth <= row.clientWidth), `${width}px: the shelf scrolls`);
	}
});

test('Back from a map returns to its book, in view and with focus', async (t) => {
	const { page } = await openApp(t, { maps: [recursionMap] });
	await page.getByRole('button', { name: 'Utilitarianism', exact: true }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).waitFor();
	await page.goBack();
	const book = page.getByRole('button', { name: 'Utilitarianism', exact: true });
	await expect(book).toBeFocused();
	// On a phone the book is below the fold until the page brings it back.
	await expect(book).toBeInViewport({ ratio: 1 });
});

// New topic with no turns left opened Home with a live composer, and the first message was refused (#393).
for (const [name, options, heading] of [
	['Begin', { late: { maps: 1 } }, (page) => page.getByRole('heading', { name: 'What would you like to understand?' })],
	['Begin after a failed map list', { mapsFail: true }, homeHeading],
	['Home without the library', { library: false }, (page) => page.getByRole('heading', { name: 'What do you want to learn?' })],
]) {
	test(`a guest with no turns left meets the sign-in card on ${name}, before writing anything`, async (t) => {
		const { page, posts } = await openApp(t, { guest: true, guestTurns: guestTurnLimit, ...options });
		await expect(heading(page)).toBeVisible();
		const gate = page.locator('.chat-gate-card');
		await expect(gate).toBeInViewport({ ratio: 1 });
		await expect(gate.getByRole('link')).toHaveCount(2);
		await expect(page.locator('#message')).toBeDisabled();
		await expect(page.locator('#guest-turns-notice')).toBeEmpty();
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
		assert.deepEqual(posts, []);
	});
}

/** A guest's open chat at the limit. Every reply in it fails. */
async function guestChat(t, { used, questionnaire }) {
	const id = `${userId}:guest-limit`;
	const settled = { submissionId: 'first', outcome: 'failed' };
	const snapshot = (messages, settlements) => ({ v: 1, conversationId: id, messages, settlements });
	const frames = [{ type: 'conversation-reset', snapshot: snapshot([], []) }, { type: 'submission-settled', ...settled },
		{ type: 'conversation-reset', snapshot: snapshot([], [settled]) }];
	const chat = {
		events: frames.map((frame, index) => `data: ${JSON.stringify({ ...frame, conversationId: id, position: { batch: 1, index } })}\n\n`).join(''),
		...(questionnaire !== undefined && { history: snapshot([{ role: 'assistant', display: 'visible', submissionId: 'asked', parts: [
			{ type: 'text', text: 'What would you check?' },
			...(questionnaire ? [{ type: 'data-questionnaire', data: { kind: 'question', submitLabel: 'Submit', items: [{ name: 'item', prompt: 'Which step?', required: true, multiple: false,
				choices: [{ value: 'check', label: 'Check' }, { value: 'retry', label: 'Retry' }] }] } }] : []),
		] }], []) }),
	};
	const key = JSON.stringify(appConfig.chatConversationStorageKey);
	const app = await openApp(t, { guest: true, guestTurns: used, library: false, chats: { [id]: chat },
		init: { content: `if (location.protocol === 'http:') localStorage.setItem(${key}, ${JSON.stringify(id)});` } });
	return { ...app, id, chat, gate: app.page.locator('.chat-gate-card'), again: app.page.getByRole('button', { name: 'Send again', exact: true }) };
}

// Send again stood beside "You've used your guest turns", the field was open, and the server refused both (#393).
test('when the last guest turn fails, sign-in shows and no Send again that would be refused, also after a reload', async (t) => {
	const { page, gate, again } = await guestChat(t, { used: guestTurnLimit - 1 });
	await page.locator('#message').fill('My last answer');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	for (const load of ['live', 'reload']) {
		if (load === 'reload') await page.reload();
		await expect(gate).toContainText('Socratink could not reply, and you’ve used your guest turns. Sign in to try it again');
		await expect(page.locator('#active-turn .you')).toContainText('My last answer');
		await expect(again).toHaveCount(0);
		await expect(page.locator('#message')).toBeDisabled();
		await expect(page.locator('#guest-turns-notice')).toBeEmpty();
	}
});

for (const [name, used, retries] of [['can go again while the grace lasts', guestTurnLimit, true], ['ends on sign-in after the last of the grace', guestTurnLimit + guestCardGrace - 1, false]]) {
	test(`a card answer that failed past the guest limit ${name} (#185)`, async (t) => {
		const { page, posts, gate, again } = await guestChat(t, { used, questionnaire: true });
		await page.getByRole('button', { name: 'Hint', exact: true }).click();
		await expect(retries ? again : gate).toBeVisible();
		await expect(retries ? gate : again).toHaveCount(0);
		await expect(page.locator('#message')).toBeDisabled();
		if (!retries) return;
		await again.click();
		await expect.poll(() => posts.length).toBe(2);
		assert.equal(posts[1].body.body, posts[0].body.body);
	});
}

test('a slow answer about sign-in does not hold back the conversation at the guest limit', async (t) => {
	const { page, context, gate } = await guestChat(t, { used: guestTurnLimit, questionnaire: false });
	await expect(gate).toBeVisible();
	let answer;
	const answered = new Promise((resolve) => { answer = resolve; });
	await context.route(`**${appConfig.authProvidersPath}`, async (route) => { await answered; await route.fulfill({ json: { google: true, github: true } }); });
	await page.reload();
	await expect(page.getByText('What would you check?', { exact: true })).toBeVisible();
	await expect(page.locator('#message')).toBeDisabled();
	await expect(page.locator('#guest-turns-notice').getByRole('link', { name: 'Sign in' })).toBeVisible();
	await expect(gate).toHaveCount(0);
	answer();
	await expect(gate).toBeVisible();
	await expect(page.locator('#guest-turns-notice')).toBeEmpty();
});

test('after sign-in in another tab, the next read of the conversation opens this one', async (t) => {
	const { page, context, id, chat, gate } = await guestChat(t, { used: guestTurnLimit, questionnaire: false });
	await expect(gate).toBeVisible();
	// The server tells a registered learner no count.
	await context.route((url) => decodeURIComponent(url.pathname) === `${appConfig.chatAgentPath}/${id}`, (route) => route.fulfill({ json: chat.history }));
	await page.evaluate(([key, newValue]) => window.dispatchEvent(new StorageEvent('storage', { key, newValue })), [appConfig.chatTurnSettledKey, `${id}\u0000signed-in`]);
	await expect(gate).toHaveCount(0);
	await expect(page.locator('#message')).toBeEnabled();
	await expect(page.locator('#guest-turns-notice')).toBeEmpty();
});

test('an unfinished placement answer survives Home', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	const answer = page.getByLabel('Your answer');
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'How a language model writes', exact: true }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await answer.fill('It predicts the next word');
	await page.goBack();
	await page.goBack();
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'How a language model writes', exact: true }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('It predicts the next word');
});

test('the logo and a reload keep a placement under way for its own map; another map opens clean', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	const answer = page.getByLabel('Your answer');
	const use = page.getByRole('textbox', { name: 'Where will you use this?' });
	const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
	await begin.waitFor();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await use.fill('A coding interview');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await answer.fill('It calls itself on a smaller input');
	await page.locator('#home-trigger').click();
	await begin.waitFor();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(use).toHaveValue('A coding interview');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('It calls itself on a smaller input');
	await page.reload();
	await begin.waitFor();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(use).toHaveValue('A coding interview');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('It calls itself on a smaller input');
	await page.locator('#home-trigger').click();
	await begin.waitFor();
	await page.getByRole('button', { name: 'Utilitarianism', exact: true }).click();
	await expect(use).toHaveValue('');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('');
});

test('an answer still being graded keeps its room through the logo and a reload: nothing moves up into its place', async (t) => {
	const map = curatedLibrary().find((topic) => topic.id === 'recursion');
	const [first, second, third] = map.questions;
	for (const { leave, secondGraded } of [{ leave: 'logo', secondGraded: false }, { leave: 'reload', secondGraded: true }]) {
		// The first answer's grade never lands; the second's lands only when this run asks for it.
		const { page, posts } = await openApp(t, { fresh: true, grade: (body) => body.roomId === first.roomId
			? new Promise(() => {}) : { json: { mark: 'solid' } } });
		const answer = page.getByLabel('Your answer');
		const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		await answer.fill('First words');
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect(page.locator('.discovery-question')).toHaveText(second.prompt);
		if (secondGraded) {
			await answer.fill('Second words');
			await page.getByRole('button', { name: 'Send answer' }).click();
			await expect(page.locator('.discovery-question')).toHaveText(third.prompt);
			await expect.poll(() => cardMarks(page)).toEqual(['pending', 'solid', 'here']);
		} else await answer.fill('Second draft');
		if (leave === 'logo') await page.locator('#home-trigger').click();
		else await page.reload();
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Carry on' }).click();
		if (secondGraded) {
			// Not checked stays in the first room, the second keeps its grade, and the third question is asked.
			await expect(page.locator('.discovery-question')).toHaveText(third.prompt);
			assert.deepEqual(await cardMarks(page), ['unchecked', 'solid', 'here']);
		} else {
			await expect(page.locator('.discovery-question')).toHaveText(second.prompt);
			assert.deepEqual(await cardMarks(page), ['unchecked', 'here', 'open']);
			await expect(answer).toHaveValue('Second draft');
			await page.getByRole('button', { name: 'Send answer' }).click();
			await expect.poll(() => posts.filter((post) => post.action === 'placement' && post.body.roomId).map((post) => [post.body.roomId, post.body.answer]))
				.toEqual([[first.roomId, 'First words'], [second.roomId, 'Second draft']]);
		}
	}
});

test('an unfinished answer comes back only under the question it was written for: a moved or reworded question opens empty', async (t) => {
	const recursion = curatedLibrary().find((topic) => topic.id === 'recursion');
	const swap = (list) => [list[0], list[2], list[1], ...list.slice(3)];
	const changes = {
		// The second and third rooms trade places, with their questions.
		moved: (map) => ({ ...map, rooms: swap(map.rooms), questions: swap(map.questions) }),
		// The same room asks a reworded question.
		reworded: (map) => ({ ...map, questions: map.questions.map((question, index) => index === 1 ? { ...question, prompt: `${question.prompt} Say it in one line.` } : question) }),
	};
	for (const [name, change] of Object.entries(changes)) {
		let changed = false;
		const shelf = () => curatedLibrary().map((map) => changed && map.id === 'recursion' ? change(map) : map);
		const { page, posts } = await openApp(t, { fresh: true, shelf });
		const answer = page.getByLabel('Your answer');
		const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		await answer.fill('First words');
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect(page.locator('.discovery-question')).toHaveText(recursion.questions[1].prompt);
		const stale = `Stale words for ${name}`;
		await answer.fill(stale);
		changed = true;
		await page.reload();
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Carry on' }).click();
		const now = change(recursion).questions[1];
		await expect(page.locator('.discovery-question')).toHaveText(now.prompt);
		// The first answer still fits its question and stays; the words written for another question do not come back.
		assert.deepEqual(await cardMarks(page), ['solid', 'here', 'open']);
		await expect(answer).toHaveValue('');
		await answer.fill('New words');
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect.poll(() => posts.filter((post) => post.action === 'placement' && post.body.roomId).map((post) => [post.body.roomId, post.body.answer]))
			.toEqual([[recursion.questions[0].roomId, 'First words'], [now.roomId, 'New words']]);
		// The words are set aside with the question they were written for, never sent.
		const aside = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? '[]'), `socratink-placement-unmatched:${userId}`);
		assert.deepEqual(aside.map((each) => [each.roomId, each.prompt, each.words]), [[recursion.questions[1].roomId, recursion.questions[1].prompt, stale]]);
		assert.ok(!posts.some((post) => JSON.stringify(post.body ?? {}).includes(stale)));
	}
});

// Jon, 2026-12-27, on a phone with an unfinished room: the big card stood over the First Encounter and pushed the books off
// the screen. The next step is one line, and the heading and the box stay where a new learner has them, at the top.
test('a learner with work gets the same Home: heading, box, one line to their next step, books, and Your maps', async (t) => {
	const { page } = await openApp(t, { guest: true, maps: [{ ...recursionMap, due: [], next: { id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls', here: true } }] });
	const step = page.getByRole('region', { name: 'Your next step' });
	const tops = [];
	for (const part of [homeHeading(page), page.locator('#chat'), step.getByRole('button', { name: 'Continue Call stack' }), page.getByRole('heading', { name: 'From the library' })]) {
		await expect(part).toBeInViewport({ ratio: 1 });
		tops.push((await part.boundingBox()).y);
	}
	assert.deepEqual(tops, [...tops].sort((a, b) => a - b));
	await expect(shelfBooks(page).first()).toBeInViewport();
	assert.equal(await step.getByRole('button').count(), 1);
	const [box, line] = await Promise.all([page.locator('#chat'), step.getByRole('button')].map((part) => part.boundingBox()));
	assert.ok(Math.abs(box.x + box.width / 2 - line.x - line.width / 2) < 1, 'the line is centred under the box');
	// A guest on a phone has no other way from Home to their maps.
	await page.getByRole('region', { name: 'From the library' }).getByRole('button', { name: 'Your maps' }).click();
	await expect(page.locator('#maps-page')).toBeVisible();
});

test('the underline draws itself the first time a device shows Home, and only then', async (t) => {
	const { page } = await openApp(t, { maps: [], motion: true });
	const drawing = () => page.locator('.begin-ink path').evaluate((path) => getComputedStyle(path).animationName);
	const drawn = () => page.evaluate((key) => localStorage.getItem(key), appConfig.beginDrawnStorageKey);
	assert.equal(await drawing(), 'begin-ink');
	// The mark waits for the stroke: a page left before it was drawn has not shown it.
	assert.equal(await drawn(), null);
	await expect.poll(drawn).toBe('1');
	await page.reload();
	await expect(homeHeading(page)).toBeVisible();
	assert.equal(await drawing(), 'none');
	await expect(page.locator('.begin-ink path')).toBeVisible();
});

// Home said a check would count as with help, and Your maps said "without help" about the same check (Fable, 2026-12-27).
test('Your maps says the same as Home about a check that will count as with help', async (t) => {
	const room = { ...recursionMap.due[0], helpedUntil: new Date(Date.now() + 3_600_000).toISOString() };
	const { page } = await openApp(t, { maps: [{ ...recursionMap, due: [room] }] });
	const warned = /^You worked on this room with the tutor .* will count as with help/;
	await expect(page.getByRole('region', { name: 'Your next step' }).getByText(warned)).toBeVisible();
	await page.getByRole('button', { name: 'Your maps' }).click();
	await expect(page.locator('#maps-ready').getByText(warned)).toBeVisible();
	await expect(page.locator('#maps-ready')).not.toContainText('without help');
});
