import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { helpedFor } from '../src/learning/help.ts';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { mountBrowserBridge } from '../src/server/durable/browser-bridge.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { DurableBusyError, openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { stepNote } from '../src/learning/step.ts';
import { askedMap, engineFixture, explainStep, pageGoal, pageLine, pageMap, pageText, roomAsk, sentinel } from './page-room-fixture.mjs';
import { helpFor } from './saved-chats-fixture.mjs';

// Failure case: a learner types a goal in their own words with a page, and the chat has no room; or it gets one whose key is not
// on the page, changes between two sends, reaches the browser, or costs the learner their message when the look-up fails.
const owner = 'learner-page';
const id = `${owner}:typed`;
const page = { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Osmosis.txt', text: pageText };
const question = explainQuestion(pageGoal);
const [first, second, explained] = ['The water goes in, I think.', 'Because the salt pulls it.', 'Water crosses toward the saltier side, which is inside the cell, so it swells.'];
const otherGoal = 'Say why a cell wall pushes back';
const otherLine = 'A cell in fresh water gains water until its wall pushes back.';
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });
const quoting = (quote) => () => JSON.stringify({ quote });
const never = () => new Promise(() => {});
const until = async (done) => {
	for (const end = Date.now() + 5_000; !await done();) { assert.ok(Date.now() < end, 'it never came'); await delay(10); }
};

/** An engine with page rooms on and a model that picks the page line. `open` starts another engine on the same stored chat, as after a crash. */
function sitting({ script = [], judge = (prompt) => prompt.startsWith('You plan') ? '{"skip": true}' : right, pick = quoting(pageLine), ...more }, run) {
	return engineFixture({ script, judge, pick }, async ({ options, prompts, requests, picks, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engines = [];
		const logged = [];
		const open = async () => {
			const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, logPick: (record) => logged.push(record), ...more });
			engines.push(engine);
			return engine;
		};
		await open();
		const engine = () => engines.at(-1);
		const submit = (text, { page, line, help, chat = id } = {}) => engine().submit(chat, text, undefined, help, undefined, undefined, undefined, page, line);
		const send = async (text, sent) => { const submission = await submit(text, sent); await settle(); return submission; };
		/** Sends the words and stops the reply once it shows some. The script must hold that reply. */
		const stopped = async (text, sent) => {
			const submission = await submit(text, sent);
			await until(async () => (await engine().snapshot(id)).messages.some((message) => message.role === 'assistant' && message.submissionId === submission && message.text));
			await engine().abort(id, submission);
			await settle();
		};
		const submissions = async (chat = id) => (await engine().snapshot(chat)).submissions;
		const reply = async (submission) => (await engine().snapshot(id)).messages.find((message) => message.role === 'assistant' && message.submissionId === submission);
		try { await run({ options, engine, open, store, prompts, requests, picks, logged, settle, submit, send, stopped, submissions, reply }); }
		finally { for (const each of engines) await each.close(); await store.close(); }
	});
}
const lines = (sent) => sent.map(({ outcome, goalLine }) => [outcome, goalLine]);
const kinds = (sent) => sent.map(({ step }) => step?.kind);

describe('a goal the learner typed, sent with a page', () => {
	it('keeps the page line the model points to, before its first reply, and after a restart', () => sitting({}, async ({ send, submissions, picks, logged, engine, open }) => {
		const submission = await send(pageGoal, { page });
		const [sent] = await submissions();
		assert.deepEqual([sent.text, sent.goalLine, sent.pick, sent.outcome], [pageGoal, pageLine, true, 'completed']);
		assert.equal(picks.length, 1);
		assert.ok(picks[0].includes(pageText) && picks[0].includes(pageGoal));
		const [{ latencyMs, ...record }, ...others] = logged;
		assert.deepEqual([record, others.length], [{ conversationId: id, submissionId: submission, outcome: 'kept', pageLength: pageText.length }, 0]);
		assert.equal(typeof latencyMs, 'number');
		await engine().close();
		await open();
		assert.deepEqual((await submissions()).map(({ goalLine, pick }) => [goalLine, pick]), [[pageLine, true]]);
	}));

	it('goes through the whole sitting as a suggested goal does, stored with help', () => sitting({}, async ({ send, submissions, reply, store, picks }) => {
		const ask = await send(pageGoal, { page });
		assert.ok((await reply(ask)).text.endsWith(question));
		assert.deepEqual(await store.latestMap(id, [owner]), askedMap());
		const answer = await send(explained);
		assert.deepEqual((await submissions()).map(({ step }) => step), [roomAsk, explainStep]);
		assert.deepEqual((await store.mapChecks(id, [owner])).map((check) => [check.submissionId, check.result, helpedFor('mark', check)]), [[answer, 'correct', true]]);
		assert.equal(picks.length, 1, 'later messages ask for none');
	}));

	it('sends the tutor the same first request as with the option off, but for the note that the question comes under its reply', async () => {
		const bodies = [];
		for (const pageRooms of [true, undefined]) await sitting({ pageRooms }, async ({ send, requests }) => {
			await send(pageGoal, { page });
			bodies.push(JSON.parse(requests[0]).messages);
		});
		const [[system, ...rest], [plainSystem, ...plainRest]] = bodies;
		assert.equal(system.content, `${stepNote(roomAsk)}\n\n${plainSystem.content}`);
		assert.deepEqual(rest, plainRest);
	});
});

describe('when no line can be verified the chat is a plain one', () => {
	const slow = { pickMs: 150 };
	for (const [name, outcome, fields] of [
		['the model says none', 'none', { pick: () => '{"none":true}' }],
		['the line is not on the page', 'off_page', { pick: quoting('Salt moves across the membrane toward the fresh side of it.') }],
		['the call fails', 'threw', { pick: () => undefined }],
		['the call never ends', 'timeout', { pick: never, ...slow }],
		['the trace write never ends', 'timeout', { trace: { record: (event) => event.attributes['socratink.operation'] === 'goal_pick' ? never() : Promise.resolve() }, ...slow }],
	]) it(name, () => sitting(fields, async ({ send, submissions, reply, logged, store, engine }) => {
		for (const [text, sent] of [[pageGoal, { page }], [first], [second], [explained]]) assert.equal((await reply(await send(text, sent))).text.includes('Give it your best try'), false, text);
		const sent = await submissions();
		assert.deepEqual(lines(sent), Array(4).fill(['completed', undefined]));
		assert.deepEqual(kinds(sent), Array(4).fill(undefined));
		assert.equal(sent[0].pick, true, 'its replies still count as help for the goal');
		assert.deepEqual(logged.map((record) => record.outcome), [outcome]);
		assert.equal(await store.latestMap(id, [owner]), undefined);
		// Said once, on the reply to the goal, and never why or which words were looked at.
		const { messages } = project(id, await engine().snapshot(id));
		assert.deepEqual(messages.filter(({ metadata }) => metadata?.noLine).map(({ id }) => id), [`${sent[0].id}:assistant`]);
	}));

	it('a goal whose line was found says nothing of it to the browser', () => sitting({}, async ({ send, engine }) => {
		await send(pageGoal, { page });
		const wire = JSON.stringify(project(id, await engine().snapshot(id)));
		assert.equal(wire.includes('noLine') || wire.includes(sentinel), false);
	}));

	it('the model look-up fails or never ends', async () => {
		for (const [outcome, stuck] of [['threw', () => Promise.reject(new Error('No model.'))], ['timeout', never]]) await sitting({}, async ({ options, store, engine, settle }) => {
			await engine().close();
			let calls = 0;
			const logged = [];
			// The first look-up is the pick's: the tutor's own comes after the message is stored.
			const other = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, pickMs: 150, logPick: (record) => logged.push(record.outcome),
				resolveModel: (...asked) => (calls += 1) === 1 ? stuck() : options.resolveModel(...asked) });
			try {
				await other.submit(id, pageGoal, undefined, undefined, undefined, undefined, undefined, page);
				await settle();
				assert.deepEqual([lines((await other.snapshot(id)).submissions), logged], [[['completed', undefined]], [outcome]]);
			} finally { await other.close(); }
		});
	});

	it('a pick is given up after 5 seconds, and the message goes', () => sitting({ pick: never }, async ({ submit, settle, submissions }) => {
		const started = Date.now();
		await submit(pageGoal, { page });
		const took = Date.now() - started;
		assert.ok(took >= 4_900 && took < 7_000, `${took} ms`);
		await settle();
		assert.deepEqual(lines(await submissions()), [['completed', undefined]]);
	}));
});

describe('one chat has one key', () => {
	/** Each pick points to another line, so a second pick would show. */
	const changing = () => { let calls = 0; return () => JSON.stringify({ quote: [pageLine, otherLine][calls++] ?? otherLine }); };

	it('a second send while the line is looked for is refused as busy, and stores nothing', () => {
		let land;
		return sitting({ pick: () => new Promise((resolve) => { land = () => resolve(JSON.stringify({ quote: pageLine })); }) }, async ({ submit, settle, submissions, picks }) => {
			const sending = submit(pageGoal, { page });
			await until(() => land);
			assert.deepEqual(await submissions(), []);
			await assert.rejects(submit(pageGoal, { page }), DurableBusyError);
			land();
			await sending;
			await settle();
			assert.deepEqual([lines(await submissions()), picks.length], [[['completed', pageLine]], 1]);
		});
	});

	it('an engine that closes while the line is looked for stores nothing and does not wait, and the retry stores one message with one key', () => {
		let calls = 0;
		return sitting({ pick: () => (calls += 1) === 1 ? never() : JSON.stringify({ quote: otherLine }) }, async ({ submit, send, engine, open, submissions, picks }) => {
			const sending = assert.rejects(submit(pageGoal, { page }));
			await until(() => picks.length === 1);
			const started = Date.now();
			await engine().close();
			await sending;
			assert.ok(Date.now() - started < 2_000, 'close does not wait out the cap');
			await open();
			assert.deepEqual(await submissions(), []);
			await send(pageGoal, { page });
			assert.deepEqual([lines(await submissions()), picks.length], [[['completed', otherLine]], 2]);
		});
	});

	it('an engine that closes mid-reply keeps the key, and the recovered turn looks for none', () => sitting({ script: [{ holds: 'What do you' }], pick: changing() },
		async ({ submit, engine, open, submissions, picks, settle }) => {
			await submit(pageGoal, { page });
			await until(async () => (await engine().snapshot(id)).messages.some((message) => message.role === 'assistant' && message.text));
			await engine().close();
			await open();
			await until(async () => (await submissions())[0].outcome);
			await settle();
			const [sent, ...more] = await submissions();
			assert.deepEqual([sent.goalLine, more.length, picks.length], [pageLine, 0, 1]);
		}));

	for (const [name, script, begin] of [['stopped', [{ holds: 'What do you' }], 'stopped'], ['failed', [{ fails: true }], 'send']]) {
		it(`the same words after a ${name} first message keep its line, with the page or without it`, async () => {
			for (const again of [undefined, { page }]) await sitting({ script: [...script], pick: changing() }, async ({ send, submissions, picks, ...tools }) => {
				await (begin === 'send' ? send : tools.stopped)(pageGoal, { page });
				await send(`  ${pageGoal} `, again);
				const sent = await submissions();
				assert.deepEqual(sent.map(({ goalLine }) => goalLine), [pageLine, pageLine]);
				assert.equal(sent[1].outcome, 'completed');
				assert.equal(picks.length, 1);
			});
		});
	}

	it('the same words with a page that takes the line back look for another', () => sitting({ script: [{ holds: 'What do you' }], pick: changing() }, async ({ stopped, send, submissions, picks }) => {
		await stopped(pageGoal, { page });
		await send(pageGoal, { page: { ...page, text: `${pageLine} That is a myth. ${otherLine}` } });
		assert.deepEqual([(await submissions()).map(({ goalLine }) => goalLine), picks.length], [[pageLine, otherLine], 2]);
	}));

	it('a first message that failed with its pick gets the line when it is sent again, from the stored page, after two failures too', async () => {
		for (const failures of [1, 2]) {
			let calls = 0;
			await sitting({ script: Array(failures).fill({ fails: true }), pick: () => (calls += 1) <= failures ? undefined : JSON.stringify({ quote: pageLine }) },
				async ({ send, submissions, picks }) => {
					await send(pageGoal, { page });
					for (let sent = 0; sent < failures; sent += 1) await send(pageGoal);
					assert.deepEqual(lines(await submissions()), [...Array(failures).fill(['failed', undefined]), ['completed', pageLine]]);
					assert.equal(picks.length, failures + 1);
					assert.ok(picks.every((prompt) => prompt === picks[0]), 'the same page and goal');
				});
		}
	});

	it('other words with no page keep no line', () => sitting({ script: [{ fails: true }], pick: changing() }, async ({ send, submissions, picks }) => {
		await send(pageGoal, { page });
		await send(otherGoal);
		assert.deepEqual([lines(await submissions()), picks.length], [[['failed', pageLine], ['completed', undefined]], 1]);
	}));
});

describe('no line is looked for', () => {
	const long = `Explain ${'why '.repeat(50)}`.trim().padEnd(201, 'x');
	for (const [name, text, sent, fields] of [['with the option off', pageGoal, { page }, { pageRooms: undefined }], ['with library maps off', pageGoal, { page }, { curatedMaps: false }],
		['for a suggested goal', pageGoal, { page, line: pageLine }], ['for a suggested goal whose line is not on the page', pageGoal, { page, line: 'Salt moves across the membrane toward the fresh side.' }],
		['with no page', pageGoal, {}], ['for two words', 'Explain osmosis', { page }], ['for 201 characters', long, { page }], ['for a goal that is on the page', otherLine, { page }]]) {
		it(name, () => sitting({ ...fields }, async ({ send, submissions, picks, logged, engine }) => {
			await send(text, sent);
			await send(first);
			// Whatever the reason, a page with no line to check against is said once, on the first reply (review of PR 769).
			assert.deepEqual(project(id, await engine().snapshot(id)).messages.map(({ metadata }) => metadata?.noLine === true),
				[false, Boolean(sent.page) && sent.line !== pageLine, false, false]);
			assert.deepEqual([picks, logged], [[], []]);
			assert.deepEqual((await submissions()).map(({ goalLine, pick }) => [goalLine, pick]), [[sent.line === pageLine ? pageLine : undefined, undefined], [undefined, undefined]]);
		}));
	}

	it('once a reply completed', () => sitting({}, async ({ send, picks, submissions }) => {
		await send('Hello');
		await send(pageGoal, { page });
		assert.deepEqual([picks, (await submissions())[1].goalLine], [[], undefined]);
	}));

	it('in a visit to another room', () => sitting({}, async ({ send, store, picks, submissions }) => {
		const home = `${owner}:home`;
		const visit = `${owner}:visit`;
		const drawn = drawMap({ goal: 'Explain osmosis', rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
			{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
			doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }] });
		assert.ok(drawn.ok);
		await store.saveMap(home, drawn.value);
		assert.deepEqual(await openVisit(store, visit, home, 'membranes'), { linked: true, mode: 'study' });
		await send(pageGoal, { page, chat: visit });
		assert.deepEqual([picks, (await submissions(visit)).map(({ goalLine, pick }) => [goalLine, pick])], [[], [[undefined, undefined]]]);
	}));
});

describe('where the picked line goes', () => {
	it('never to the browser: not the receipt, the chat, the map or Home', () => sitting({}, async ({ engine, settle, store, submissions }) => {
		const app = new Hono();
		mountSkillMapRoute(app, store, async () => [], engine());
		mountBrowserBridge(app, engine(), async () => ({ provider: 'jon-local', modelId: 'fake' }));
		const path = `/${encodeURIComponent(id)}`;
		for (const body of [{ body: pageGoal, page }, { body: first }, { body: second }, { body: explained }]) {
			const receipt = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'user', ...body }) });
			assert.equal(receipt.status, 202);
			await settle();
			const map = await app.request(`${path}/map`);
			assert.equal(map.status, 200);
			for (const shown of [await receipt.text(), await (await app.request(path)).text(), await map.text(), JSON.stringify(await store.listMaps([owner]))]) {
				assert.equal(shown.includes(sentinel), false, body.body);
			}
		}
		assert.deepEqual(kinds(await submissions()), ['room-ask', 'room-next', 'room-over', 'room-over'], 'the room was there to show it');
	}));

	it('to the tutor only once the question was asked, as for a suggested goal', async () => {
		const notes = [];
		for (const line of [undefined, pageLine]) await sitting({}, async ({ send, requests }) => {
			const held = [];
			for (const [text, sent] of [[pageGoal, { page, line }], ['idk'], [first], [second], ['Can I get a hint?']]) {
				const before = requests.length;
				await send(text, sent);
				held.push(requests.slice(before).some((body) => JSON.stringify(JSON.parse(body).messages.filter(({ role }) => role === 'system' || role === 'developer')).includes(sentinel)));
			}
			notes.push(held);
		});
		assert.equal(notes[0][0], false, 'no note holds the key in the reply that asks');
		assert.deepEqual(notes[0], notes[1]);
	});

	it('its replies are help for other chats on the goal and on the line, and on the goal alone when there is no line', async () => {
		for (const [pick, kept] of [[quoting(pageLine), true], [() => '{"none":true}', false]]) {
			const roomLab = createSqliteRoomLabStore(':memory:');
			await sitting({ pick, roomLab }, async ({ send, store, engine }) => {
				await send(pageGoal, { page });
				const owner = id.split(':')[0];
				const helped = async (name, map) => {
					await store.saveMap(`${owner}:${name}`, map);
					return (await helpFor({ store, roomLab, readChat: engine().readChat, chats: [id] }, `${owner}:${name}`, 'page-1')).length;
				};
				assert.equal(await helped('goal', pageMap({ line: 'Another line of another page.' })), 1);
				assert.equal(await helped('line', pageMap({ goal: 'Say when a plant stands firm' })), kept ? 1 : 0);
			});
			await roomLab.close();
		}
	});
});
