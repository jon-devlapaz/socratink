import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { mountBrowserBridge } from '../src/server/durable/browser-bridge.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { questionnaireFromPresentQuestion } from '../src/questionnaire.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { hintRequestText } from '../src/ui/chat-turns.ts';
import { expect, openApp, userId } from './home-browser.mjs';
import { engineFixture, explainStep, pageGoal, pageLine, pageText } from './page-room-fixture.mjs';

// Failure case (#658): a map read fails for a moment while a written question is on the learner's screen. The answer was
// stored with no step, so the tutor got no note, and the learner's next message was graded on the question before it.
const owner = 'learner-lookup';
const id = `${owner}:one`;
const home = curatedHomeId(owner, 'recursion');
const authored = curatedAtHome(home).checks.get('base-case');
const grade = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
const answers = ['It must check whether it has reached the base case.', 'It would never stop, so the stack would overflow.'];
const failures = { rejects: async () => { throw new Error('map offline'); }, 'never answers': () => new Promise(() => {}) };
const lookups = ['learner', 'linkedRoom', 'mapHome'];

/** One chat on an engine whose map reads can fail. `fail.at` names the read that fails, once, on the next send. */
function chat(run) {
	return engineFixture({ judge: () => grade }, async ({ options, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const fail = {};
		const once = (name, read) => (...args) => {
			if (fail.at !== name) return read(...args);
			delete fail.at;
			return fail.how();
		};
		const reports = [];
		const engine = await openEngine({ ...options, curatedMaps: true, pageRooms: true,
			skillMap: { ...store, linkedRoom: once('linkedRoom', store.linkedRoom.bind(store)), mapHome: once('mapHome', store.mapHome.bind(store)) },
			learnerIds: once('learner', async (user) => [user]), report: (category) => reports.push(category) });
		const app = new Hono();
		mountBrowserBridge(app, engine, async () => undefined);
		const submissions = async () => (await engine.snapshot(id)).submissions;
		const send = async (body, more = {}) => {
			const response = await app.request(`/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'user', body, ...more }) });
			if (response.status !== 202) return response;
			const { submissionId } = await response.json();
			for (let attempt = 0; attempt < 500 && !(await submissions()).find((entry) => entry.id === submissionId)?.outcome; attempt++) await delay(20);
			for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
			return response;
		};
		/** Sends the words while the read at `at` fails, and gives the status. */
		const sendWhile = async (at, how, body) => {
			Object.assign(fail, { at, how });
			const { status } = await send(body);
			assert.equal(fail.at, undefined, `${at} was read, and failed`);
			return status;
		};
		/** Refused, stored nowhere and logged. */
		const refused = async (at, how, body) => {
			const before = await submissions();
			assert.equal(await sendWhile(at, how, body), 503);
			assert.deepEqual(await submissions(), before, 'nothing was stored');
			assert.deepEqual(reports.filter((category) => category === 'due_lookup_failed'), ['due_lookup_failed']);
		};
		try { await run({ store, send, sendWhile, refused, submissions }); }
		finally { await engine.close(); await store.close(); }
	});
}

/** A study visit to a library room. `record` gives each stored answer with the question its step names, and the item it was graded as. */
const room = (run) => chat(async ({ store, ...rest }) => {
	await store.saveMap(home, curatedAtHome(home).map);
	await store.linkMap(id, home, 'base-case', new Date(), 'study');
	const record = async () => {
		const checks = await store.checks(id, [owner]);
		return (await rest.submissions()).map(({ id: submissionId, text, step }) => [text,
			step?.kind === 'room-start' ? step.question : step?.open?.question, checks.filter((check) => check.submissionId === submissionId).map((check) => check.item)]);
	};
	await run({ ...rest, record });
});
const paired = [[answers[0], authored[0].prompt, [0]], [answers[1], authored[1].prompt, [1]]];

describe('a map read that fails while a written question is open', () => {
	it('control: with every read working, each answer keeps the question it answered', () => room(async ({ send, record }) => {
		for (const text of answers) assert.equal((await send(text)).status, 202);
		assert.deepEqual(await record(), paired);
	}));

	for (const [name, how] of Object.entries(failures)) for (const at of lookups) {
		it(`${at} ${name}: the answer is not taken, and sent again it is graded once, on its own question`, () => room(async ({ send, refused, record }) => {
			await send(answers[0]);
			await refused(at, how, answers[1]);
			assert.equal((await send(answers[1])).status, 202);
			assert.deepEqual(await record(), paired);
		}));
	}

	it('the same in a chat that a typed topic opened on a written question', () => chat(async ({ send, refused, submissions }) => {
		await send('I want to learn recursion.');
		const [{ step }] = await submissions();
		assert.equal(step.kind, 'curated-start');
		await refused('linkedRoom', failures.rejects, answers[0]);
		assert.equal((await send(answers[0])).status, 202);
		assert.equal((await submissions())[1].step.open.question, step.question);
	}));

	// Failure case: the first read of a typed topic's first message was only slow (a cold database). The message was refused,
	// and its read went on and saved the topic's map. Sent again, as the page asks, it found that map and got no step, and
	// neither did any message after it: the chat ran on the library map with no written question, and the answer after a hint
	// was stored as the learner's own work.
	it('a typed topic refused on a slow read opens its room when it is sent again', () => chat(async ({ store, send, refused, submissions }) => {
		const topic = 'I want to learn recursion.';
		await refused('linkedRoom', () => delay(2_200), topic);
		while (!(await store.latestMap(id, [owner]))) await delay(20);
		assert.equal((await send(topic)).status, 202);
		await send(hintRequestText);
		await send(answers[0]);
		const sent = await submissions();
		assert.deepEqual(sent.map(({ step }) => step?.kind), ['curated-start', 'room-help', 'room-next']);
		assert.deepEqual((await store.mapChecks(id, [owner])).map(({ submissionId, item, seenHelp }) => [submissionId, item, seenHelp]),
			[[sent[2].id, 0, true]], 'only the answer is graded: on the room\'s first question, as an answer after help');
		// Named again later in a chat that has begun, the topic is an answer like any other: only a first message is asked for a start.
		await send(topic);
		assert.equal((await submissions()).at(-1).step?.kind, 'room-next');
	}));

	it('the same on the explain question of the learner\'s own page goal', () => goalChat(async ({ send, refused, submissions }) => {
		await send('Because the salt pulls it.');
		assert.equal((await submissions()).at(-1).step?.kind, 'room-ask');
		const explained = 'Water crosses toward the saltier side, which is inside the cell, so it swells.';
		await refused('learner', failures.rejects, explained);
		assert.equal((await send(explained)).status, 202);
		assert.deepEqual((await submissions()).at(-1).step, explainStep);
	}));
});

/** A chat on a goal from the learner's page, one answer before Socratink asks its written question. */
const goalChat = (run) => chat(async (rest) => {
	await rest.send(pageGoal, { page: { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Osmosis.txt', text: pageText }, goalLine: pageLine });
	await rest.send('The water goes in, I think.');
	await run(rest);
});

describe('a map read that fails while no written question is open', () => {
	for (const [name, how] of Object.entries(failures)) for (const at of lookups) {
		it(`${at} ${name}: the chat goes on`, () => goalChat(async ({ send, sendWhile, submissions }) => {
			assert.equal(await sendWhile(at, how, 'Because the salt pulls it.'), 202);
			assert.equal((await submissions()).at(-1).outcome, 'completed');
			assert.equal((await send('It pushes back later.')).status, 202);
		}));
	}

	// Failure case: the room's written questions ran out, and the page says that replies here are not graded. The chat alone
	// says so, with no read. Yet with the learner lookup down the next message was stored with no step, so it was graded,
	// and the map counted it as one more answer of the learner's own.
	for (const [name, how] of Object.entries(failures)) {
		it(`learner ${name} after the room ended: the chat goes on, and the message is still not graded`, () => room(async ({ send, sendWhile, submissions, record }) => {
			for (const text of [...answers, 'A folder with no folders inside it.']) await send(text);
			assert.equal(await sendWhile('learner', how, 'A leaf has no children, so the walk stops there.'), 202);
			assert.equal((await submissions()).at(-1).outcome, 'completed');
			assert.equal((await send('And it gives back its own value.')).status, 202);
			assert.deepEqual((await record()).map(([, , graded]) => graded), [[0], [1], [2], [], []], 'only the answers to the room\'s three questions are graded');
			assert.deepEqual((await submissions()).map(({ step }) => step?.kind), ['room-start', 'room-next', 'room-next', 'room-over', 'room-over']);
		}));
	}

	it('the same in a chat that a typed topic opened, after its first room ended', () => chat(async ({ store, send, sendWhile, submissions }) => {
		for (const text of ['I want to learn recursion.', ...answers, 'A folder with no folders inside it.']) await send(text);
		assert.equal(await sendWhile('learner', failures.rejects, 'A leaf has no children, so the walk stops there.'), 202);
		const sent = await submissions();
		assert.deepEqual(sent.map(({ step, outcome }) => [step?.kind, outcome]),
			[['curated-start', 'completed'], ['room-next', 'completed'], ['room-next', 'completed'], ['room-next', 'completed'], ['room-over', 'completed']]);
		assert.deepEqual((await store.mapChecks(id, [owner])).map(({ submissionId }) => submissionId), sent.slice(1, 4).map((entry) => entry.id),
			'only the answers to the room\'s three questions are graded');
	}));
});

const said = (role, submissionId, ...parts) => ({ id: `${role}-${submissionId}`, role, display: 'visible', submissionId, parts });
const words = (text) => ({ type: 'text', text, state: 'done' });

/** The page on a room's chat that holds these messages, with every send refused by the 503 until `take()`. */
async function refusingPage(t, messages) {
	const conversation = `${userId}:room`;
	const chats = { [conversation]: { history: { v: 1, conversationId: conversation, messages,
		settlements: [...new Set(messages.map((message) => message.submissionId))].map((submissionId) => ({ submissionId, outcome: 'completed' })) } } };
	const [key, value] = [appConfig.chatConversationStorageKey, conversation].map((each) => JSON.stringify(each));
	const opened = await openApp(t, { maps: [], chats, init: { content: `if (location.protocol === 'http:' && !localStorage.getItem(${key})) localStorage.setItem(${key}, ${value});` } });
	const { page } = opened;
	const refused = [];
	let refuse = true;
	await page.route('**/api/agents/**', (route) => {
		if (route.request().method() !== 'POST' || !refuse) return route.fallback();
		refused.push(route.request().postDataJSON());
		return route.fulfill({ status: 503, json: { error: { type: 'due_lookup_failed', message: 'Your map could not be checked. Please try again.' } } });
	});
	return { ...opened, conversation, refused, take: () => { refuse = false; }, field: page.locator('#message'), notSent: page.locator('.request-state.not-admitted') };
}

describe('the page, when the server refuses an answer in a room', () => {
	it('says it was not sent, keeps the words through a reload, and sends them again', async (t) => {
		const { page, posts, conversation, take, field, notSent } = await refusingPage(t, [said('user', 'one', words(answers[0])), said('assistant', 'one', words(`Yes.\n\n${authored[1].prompt}`))]);
		await expect(page.getByText(authored[1].prompt)).toBeVisible();
		const send = page.getByRole('button', { name: 'Send message', exact: true });
		await field.fill(answers[1]);
		await send.click();
		await expect(notSent).toContainText('Not sent');
		await expect(notSent).toContainText('Your map could not be checked. Please try again.');
		await expect(field).toHaveValue(answers[1]);
		await page.reload();
		await expect(page.getByText(authored[1].prompt)).toBeVisible();
		await expect(field).toHaveValue(answers[1]);
		await send.click();
		await expect(notSent).toBeVisible();
		assert.equal(posts.length, 0);
		take();
		await notSent.getByRole('button', { name: 'Send again' }).click();
		await expect.poll(() => posts.map(({ id: sentTo, body }) => [sentTo, body.body])).toEqual([[conversation, answers[1]]]);
	});

	// Send again sent the half-written answer in place of the refused press, so it was graded, and at a later check spent
	// the one attempt (review of PR 691).
	const card = (definition) => ({ type: 'data-questionnaire', data: definition });
	const consent = card({ ...questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.', choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }), kind: 'reveal-consent' });
	const question = card(questionnaireFromPresentQuestion({ prompt: 'Which one stops it?', choices: [{ value: 'base', label: 'The base case' }, { value: 'loop', label: 'The loop' }] }));
	for (const { press, last, body, choose } of [
		{ press: 'Hint', last: words(authored[1].prompt), body: { body: hintRequestText } },
		{ press: 'See it', last: consent, body: { body: 'Questionnaire answers:\n- I can show a full answer.: See it' } },
		{ press: 'Try once more', last: consent, body: { body: 'Questionnaire answers:\n- I can show a full answer.: Try once more' } },
		{ press: 'Hint', last: question, body: { cardHelp: { kind: 'hint', sourceId: 'two' } } },
		{ press: 'Submit', choose: 'The base case', last: question, body: { cardAnswer: { sourceId: 'two', values: ['base'] } } },
	]) it(`${press} on ${last === question ? 'a card' : last === consent ? 'the full-answer card' : 'the written question'}, refused: Send again is that press, and the half-written answer stays`, async (t) => {
		const { page, posts, refused, take, field, notSent } = await refusingPage(t, [said('user', 'one', words(answers[0])), said('assistant', 'one', words(authored[0].prompt)),
			said('user', 'two', words('It stops there.')), said('assistant', 'two', last)]);
		const half = 'It would never';
		// A card hides the composer until its press is refused.
		if (last.type === 'text') await field.fill(half);
		if (choose) await page.locator('#active-turn').getByRole('radio', { name: choose }).click();
		await page.locator('#active-turn').getByRole('button', { name: press, exact: true }).click();
		await expect(notSent).toBeVisible();
		assert.equal(refused.length, 1);
		assert.deepEqual({ ...refused[0], ...body }, refused[0], 'the press was refused');
		if (last.type !== 'text') await field.fill(half);
		await expect(field).toHaveValue(half);
		take();
		await notSent.getByRole('button', { name: 'Send again' }).click();
		await expect.poll(() => posts.map((post) => post.body)).toEqual(refused);
		await expect(field).toHaveValue(half);
	});
});
