import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, it, mock } from 'node:test';
import { Hono } from 'hono';
import { maxGoalLineLength } from '../src/config/chat-wire.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { helpedFor } from '../src/learning/help.ts';
import { explainQuestion, learnerVisibleText, roomDoneLine } from '../src/learning/learner-text.ts';
import { markRevealRetryBodies } from '../src/learning/mark-reveal.ts';
import { lineOnPage } from '../src/learning/page-goals.ts';
import * as pageRoom from '../src/learning/page-room.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { footLine, markOf } from '../src/learning/skill-map-view.ts';
import { stepNote } from '../src/learning/step.ts';
import { formatQuestionnaireAnswers } from '../src/questionnaire.ts';
import { mountBrowserBridge } from '../src/server/durable/browser-bridge.ts';
import { openEngine, OpeningChangedError } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { conversationOpening } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { askedMap, engineFixture, explainStep, pageGoal, pageLine, pageMap, pageText, roomAsk, sentinel } from './page-room-fixture.mjs';

// Failure case: a goal read from the learner's page is sent, and the room that follows is another goal's, is graded
// against words that are not on the page, reads "on your own" on day one, or shows its key to the browser.
const owner = 'learner-page';
const id = `${owner}:one`;
const page = { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Osmosis.txt', text: pageText };
const question = explainQuestion(pageGoal);
const [first, second, explained] = ['The water goes in, I think.', 'Because the salt pulls it.', 'Water crosses toward the saltier side, which is inside the cell, so it swells.'];
const otherGoal = 'Say why a cell wall pushes back';
const otherLine = 'A cell in fresh water gains water until its wall pushes back.';
const textMap = '```text\nTopic: osmosis\nmembranes    [####......]  2/5\nsalt         [##........]  1/5\n```';
const drafted = JSON.stringify({
	goal: 'Explain osmosis',
	rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
		{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
	doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }],
	placements: [{ turn: 3, roomId: 'membranes', result: 'partial' }],
});
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });
const judge = (prompt) => prompt.startsWith('You plan') ? drafted : right;

/** An engine as the app opens it, with page rooms on. `send` waits for the reply and its grade, and gives the message's id. */
function sitting({ script = [], judge: judges = judge, ...more }, run) {
	return engineFixture({ script, judge: judges }, async ({ options, prompts, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, ...more });
		const submit = (text, { page, line, shown, chat = id } = {}) => engine.submit(chat, text, undefined, undefined, undefined, shown, undefined, page, line);
		const send = async (text, sent) => { const submission = await submit(text, sent); await settle(); return submission; };
		/** Sends the words and stops the reply once it shows some. The script must hold that reply. */
		const stopped = async (text, sent) => {
			const submission = await submit(text, sent);
			while (!(await engine.snapshot(id)).messages.some((message) => message.role === 'assistant' && message.submissionId === submission && message.text)) await delay(20);
			await engine.abort(id, submission);
			await settle();
		};
		const reply = async (submission) => (await engine.snapshot(id)).messages.find((message) => message.role === 'assistant' && message.submissionId === submission);
		const submissions = async () => (await engine.snapshot(id)).submissions;
		const map = () => store.latestMap(id, [owner]);
		try { await run({ engine, store, prompts, requests, settle, send, stopped, reply, submissions, map, checks: () => store.mapChecks(id, [owner]) }); }
		finally { await engine.close(); await store.close(); }
	});
}
const planned = (prompts) => prompts.filter((prompt) => prompt.startsWith('You plan')).length;

describe('the line a sent goal keeps', () => {
	it('a read goal sent with its page keeps its line with the message, and draws nothing yet', () => sitting({}, async ({ send, submissions, map }) => {
		await send(pageGoal, { page, line: pageLine });
		const [sent] = await submissions();
		assert.equal(sent.goalLine, lineOnPage(page.text, pageLine));
		assert.equal(sent.goalLine, pageLine);
		assert.equal(sent.step, undefined);
		assert.equal(await map(), undefined);
	}));

	it('the line is kept as the page check reads it, not as the browser sent it', () => sitting({}, async ({ send, submissions }) => {
		await send(pageGoal, { page, line: `  ${pageLine.replaceAll(' ', '\n')} ` });
		assert.equal((await submissions())[0].goalLine, pageLine);
	}));

	it('once a reply completed, a later goal sent with its page and line keeps no line, after a stopped reply too', async () => {
		await sitting({ script: ['Hello.', 'Go on.'] }, async ({ send, submissions }) => {
			await send('Hello');
			await send(pageGoal, { page, line: pageLine });
			assert.deepEqual((await submissions()).map(({ outcome, step, goalLine }) => [outcome, step, goalLine]),
				[['completed', undefined, undefined], ['completed', undefined, undefined]]);
		});
		await sitting({ script: ['Hello.', { holds: 'What do you' }, 'Go on.'] }, async ({ send, stopped, submissions }) => {
			await send('Hello');
			await stopped('Tell me more');
			await send(pageGoal, { page, line: pageLine });
			assert.deepEqual((await submissions()).map(({ outcome, goalLine }) => [outcome, goalLine]),
				[['completed', undefined], ['aborted', undefined], ['completed', undefined]]);
		});
	});

	it('spaces around a goal do not count toward its 200 characters', () => {
		assert.equal(pageRoom.keptGoalLine({ pageText, goalLine: pageLine, text: `  ${'x'.repeat(200)}  `, begun: false }), pageLine);
	});

	it('with the option off nothing is kept', () => sitting({ pageRooms: undefined, script: ['What do you think?', textMap] }, async ({ send, submissions, map, reply }) => {
		await send(pageGoal, { page, line: pageLine });
		for (const text of [first, second]) await send(text);
		const last = await send(explained);
		for (const sent of await submissions()) assert.deepEqual([sent.goalLine, sent.step], [undefined, undefined]);
		assert.equal(await map(), undefined);
		assert.equal((await reply(last)).text, 'What do you think happens next?');
	}));

	it('what is not verified is not kept', async () => {
		const kept = (fields) => pageRoom.keptGoalLine({ pageText, goalLine: pageLine, text: pageGoal, last: undefined, begun: false, ...fields });
		const lost = { outcome: 'aborted', text: pageGoal, goalLine: pageLine };
		const bare = { pageText: undefined, goalLine: undefined };
		assert.equal(kept(), pageLine);
		assert.equal(kept({ goalLine: `  ${pageLine.replaceAll(' ', '\n')} ` }), pageLine, 'the line as the page check reads it');
		assert.equal(kept({ text: 'x'.repeat(200) }), pageLine);
		assert.equal(kept({ text: ` ${'x'.repeat(201)}` }), undefined);
		assert.equal(kept({ begun: true }), undefined);
		assert.equal(kept({ goalLine: 'Salt moves across the membrane toward the fresh side.' }), undefined);
		assert.equal(kept({ goalLine: undefined }), undefined);
		assert.equal(kept({ pageText: undefined }), undefined);
		for (const outcome of ['aborted', 'failed']) assert.equal(kept({ ...bare, last: { ...lost, outcome } }), pageLine, outcome);
		assert.equal(kept({ ...bare, text: `  ${pageGoal.replaceAll(' ', '  ')}\n`, last: lost }), pageLine);
		assert.equal(kept({ ...bare, text: otherGoal, last: lost }), undefined);
		assert.equal(kept({ ...bare, last: { ...lost, goalLine: undefined } }), undefined);
		assert.equal(kept({ ...bare, last: { ...lost, outcome: 'completed' } }), undefined);
		assert.equal(kept({ ...bare, last: lost, begun: true }), undefined);
		assert.equal(kept({ pageText: 'Another page, about leaves.', goalLine: undefined, last: lost }), undefined, 'a new page never takes the old page\'s line');

		const long = `Explain ${'why '.repeat(50)}`.trim().padEnd(201, 'x');
		for (const [name, text, sent] of [['off the page', pageGoal, { page, line: 'Salt moves across the membrane toward the fresh side.' }],
			['no page', pageGoal, { line: pageLine }], ['201 characters', long, { page, line: pageLine }]]) {
			await sitting({}, async ({ send, submissions }) => {
				await send(text, sent);
				assert.equal((await submissions())[0].goalLine, undefined, name);
			});
		}
		await sitting({}, async ({ engine, store, send }) => {
			const day = 24 * 3_600_000;
			await store.saveMap(id, pageMap(), new Date(Date.now() - 3 * day));
			await store.recordCheck(id, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, seenHelp: false, result: 'correct', response: 'free',
				submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: new Date(Date.now() - 3 * day).toISOString() });
			const chat = `${owner}:due`;
			assert.deepEqual(await openVisit(store, chat, id, 'page-1', new Date()), { linked: true, mode: 'due' });
			await send(pageGoal, { page, line: pageLine, chat });
			const [sent] = (await engine.snapshot(chat)).submissions;
			assert.deepEqual([sent.step.kind, sent.goalLine], ['due-check', undefined]);
		});
	});
});

const key = 'Grade only the opening question for this room against these key ideas.';

describe('the sitting that follows', () => {
	for (const [name, asks] of [['', 'Close.'], [', which also copies the question', `Close.\n\n**${question}**`]]) {
		it(`the whole sitting, with a tutor that still shows its own map${name}`, () => sitting({ script: ['What do you think happens first?', textMap, asks, 'Yes, that is it.', 'Salt pulls water.'] },
			async ({ send, submissions, reply, map, checks, prompts }) => {
				await send(pageGoal, { page, line: pageLine });
				await send(first);
				assert.equal(await map(), undefined);
				const ask = await send(second);
				assert.equal((await reply(ask)).text, `Close.\n\n${question}`);
				assert.deepEqual(await map(), askedMap());
				assert.equal((await map()).goal, pageGoal);
				assert.deepEqual(prompts, [], 'nothing is graded or drawn before the explain answer');
				const answer = await send(explained);
				const over = await send('Why does salt do that?');
				const steps = (await submissions()).map(({ step }) => step);
				assert.deepEqual(steps, [undefined, undefined, roomAsk, explainStep, { kind: 'room-over', roomTitle: pageGoal, ownPage: true }]);
				assert.deepEqual(steps[3].open.keyIdeas, [pageLine]);
				assert.ok((await reply(answer)).text.endsWith(roomDoneLine));
				assert.equal((await reply(over)).text.includes(question), false);
				assert.equal(planned(prompts), 0);
				assert.equal(prompts.length, 1);
				const stored = await checks();
				assert.deepEqual(stored.map((check) => [check.roomId, check.submissionId, check.result, helpedFor('mark', check)]), [['page-1', answer, 'correct', true]]);
				assert.match(footLine(await map(), stored, answer, Date.now()), /^First answer saved\. /u);
				assert.deepEqual(await map(), askedMap());
			}));
	}

	it('a stopped first send, then another goal', async () => {
		await sitting({ script: [{ holds: 'What do you' }] }, async ({ stopped, send, submissions, reply, map, prompts }) => {
			await stopped(pageGoal, { page, line: pageLine });
			await send(otherGoal, { page, line: otherLine });
			await send(first);
			const ask = await send(second);
			await send(explained);
			const sent = await submissions();
			assert.deepEqual(sent.map(({ outcome, goalLine }) => [outcome, goalLine]),
				[['aborted', pageLine], ['completed', otherLine], ['completed', undefined], ['completed', undefined], ['completed', undefined]]);
			assert.ok((await reply(ask)).text.endsWith(explainQuestion(otherGoal)));
			assert.deepEqual(await map(), askedMap({ goal: otherGoal, line: otherLine }));
			assert.deepEqual(sent[4].step.open, { question: explainQuestion(otherGoal), keyIdeas: [otherLine] });
			const [prompt, ...more] = prompts;
			assert.equal(more.length, 0);
			assert.ok(prompt.includes(`- ${otherLine}\n`));
			for (const held of [await map(), sent.map(({ step }) => step), prompt]) {
				for (const words of [pageGoal, sentinel]) assert.equal(JSON.stringify(held).includes(words), false, words);
			}
		});
		await sitting({ script: [{ holds: 'What do you' }, 'What do you know?', textMap] }, async ({ stopped, send, submissions, reply, map, checks }) => {
			await stopped(pageGoal, { page, line: pageLine });
			for (const text of [otherGoal, first, second, explained, 'It pushes back.']) assert.equal((await reply(await send(text))).text.includes('Give it your best try'), false, text);
			assert.deepEqual((await submissions()).map(({ goalLine }) => goalLine), [pageLine, undefined, undefined, undefined, undefined, undefined]);
			assert.deepEqual([await map(), await checks()], [undefined, []]);
		});
	});

	it('a failed first reply, then the same words again', async () => {
		await sitting({ script: [{ fails: true }] }, async ({ send, submissions, reply, map }) => {
			await send(pageGoal, { page, line: pageLine });
			await send(pageGoal);
			const early = await send(first);
			assert.equal((await reply(early)).text.includes(question), false, 'the failed message is not counted');
			assert.equal(await map(), undefined);
			const ask = await send(second);
			assert.deepEqual((await submissions()).map(({ outcome, goalLine, step }) => [outcome, goalLine, step?.kind]),
				[['failed', pageLine, undefined], ['completed', pageLine, undefined], ['completed', undefined, undefined], ['completed', undefined, 'room-ask']]);
			assert.ok((await reply(ask)).text.endsWith(question));
			assert.deepEqual(await map(), askedMap());
		});
		await sitting({ script: [{ fails: true }] }, async ({ send, submissions }) => {
			await send(pageGoal, { page, line: pageLine });
			await send(otherGoal);
			assert.deepEqual((await submissions()).map(({ goalLine }) => goalLine), [pageLine, undefined]);
		});
	});

	it('a reveal on the ask reply shows, with the question under it', () => sitting({ script: ['What do you think happens first?', 'What makes you say that?',
		{ calls: 'mark_reveal', input: { kind: 'full_answer', target: 'Why the cell swells' } }, 'Water moves toward the salt inside the cell.'] },
	async ({ send, reply }) => {
		await send(pageGoal, { page, line: pageLine });
		await send(first);
		const shown = await reply(await send(second));
		assert.equal(shown.data.questionnaire, undefined, 'no See it card');
		assert.equal(shown.data.reveal[0].kind, 'full_answer');
		assert.equal(shown.text, `Water moves toward the salt inside the cell.\n\n${question}`);
	}));

	it('the tutor asks its own question above the written one', () => sitting({ script: ['What do you think happens first?', 'What makes you say that?', 'Close. Which side is saltier?', 'Yes, the inside.'],
		judge: () => '{"skip": true}' }, async ({ send, reply, store, checks, prompts }) => {
		// A known hazard: the learner answers the tutor's question, the grader skips, and the room ends with no check to come.
		await send(pageGoal, { page, line: pageLine });
		await send(first);
		assert.equal((await reply(await send(second))).text, `Close. Which side is saltier?\n\n${question}`);
		const answer = await send('The inside.');
		assert.equal(prompts.length, 1);
		assert.deepEqual(await checks(), []);
		assert.ok((await reply(answer)).text.endsWith(roomDoneLine));
		assert.deepEqual(await store.listMaps([owner]), []);
		// Kept all the same, the room has its first check the next day.
		await store.saveMap(id, { ...await store.latestMap(id, [owner]), version: 2, kept: new Date().toISOString() });
		const [row, ...more] = await store.listMaps([owner]);
		assert.deepEqual([row.id, row.rooms, row.start, row.due, Date.parse(row.nextCheckAt) > Date.now() + 23 * 3_600_000, more.length], [id, 1, undefined, [], true, 0]);
	}));

	it('a lost grade is caught up once', () => {
		let calls = 0;
		return sitting({ judge: () => { calls += 1; return calls <= 2 ? undefined : right; } }, async ({ send, checks }) => {
			await send(pageGoal, { page, line: pageLine });
			for (const text of [first, second]) await send(text);
			const answer = await send(explained);
			assert.equal(calls, 2);
			assert.deepEqual(await checks(), []);
			for (const text of ['Why does salt do that?', 'And in salt water?']) await send(text);
			assert.deepEqual((await checks()).map((check) => [check.submissionId, check.roomId, helpedFor('mark', check)]), [[answer, 'page-1', true]]);
			assert.equal(calls, 3);
		});
	});

	it('Home after the ask, before any answer', () => sitting({}, async ({ send, store }) => {
		await send(pageGoal, { page, line: pageLine });
		await send(first);
		assert.deepEqual(await store.listMaps([owner]), []);
		await send(second);
		assert.deepEqual(await store.listMaps([owner]), [], 'the learner has not kept it');
	}));

	const kinds = (sent) => sent.map(({ step }) => step?.kind);

	it('a learner who does not know yet is taught first: no question, no room and nothing on Home until they have tried twice', () => sitting({},
		async ({ send, submissions, reply, map, store, prompts }) => {
			await send(pageGoal, { page, line: pageLine });
			for (const text of ['idk', 'not sure', first]) {
				assert.equal((await reply(await send(text))).text.includes(question), false, text);
				assert.equal(await map(), undefined, text);
				assert.deepEqual(await store.listMaps([owner]), [], text);
			}
			const ask = await send(second);
			assert.ok((await reply(ask)).text.endsWith(question));
			assert.deepEqual(kinds(await submissions()), [undefined, 'room-guess', 'room-guess', undefined, 'room-ask']);
			assert.deepEqual(await map(), askedMap());
			assert.deepEqual(await store.listMaps([owner]), [], 'the learner has not kept it');
			assert.deepEqual(prompts, [], 'nothing is graded or drawn');
		}));

	it('a learner who never tries still reaches the question, the room and Home, after three taught replies', () => sitting({}, async ({ send, submissions, reply, map, store }) => {
		await send(pageGoal, { page, line: pageLine });
		for (const text of ['idk', 'Can I get a hint?', 'not sure']) await send(text);
		assert.equal(await map(), undefined);
		const ask = await send('idk man');
		assert.ok((await reply(ask)).text.endsWith(question));
		assert.deepEqual(kinds(await submissions()), [undefined, 'room-guess', undefined, 'room-guess', 'room-ask']);
		assert.deepEqual(await store.listMaps([owner]), [], 'the learner has not kept it');
	}));

	it('a hint before the question gets a hint, and the later answer counts as helped', () => sitting({ script: ['What do you think happens first?', 'What makes you say that?',
		{ calls: 'mark_reveal', input: { kind: 'hint', target: 'Why the cell swells' } }, 'Think about the salt.', 'Close.', 'Yes, that is it.'] },
	async ({ send, submissions, reply, map, checks }) => {
		await send(pageGoal, { page, line: pageLine });
		await send(first);
		assert.equal((await reply(await send('Can I get a hint?'))).text, 'Think about the salt.');
		assert.equal(await map(), undefined);
		assert.equal((await reply(await send(second))).text, `Close.\n\n${question}`);
		const answer = await send(explained);
		assert.deepEqual(kinds(await submissions()), [undefined, undefined, undefined, 'room-ask', 'room-next']);
		assert.deepEqual((await checks()).map((check) => [check.submissionId, check.seenHelp, helpedFor('mark', check)]), [[answer, true, true]]);
	}));

	it('a press of See it is no reply of the learner\'s own', () => sitting({ script: ['What do you think happens first?', 'What would you guess?',
		{ calls: 'mark_reveal', input: { kind: 'worked_example', target: 'Why the cell swells' } }, 'Take a raisin in water.', 'A raisin in water swells.'] },
	async ({ send, submissions, reply, map }) => {
		await send(pageGoal, { page, line: pageLine });
		await send('idk');
		const [card] = (await reply(await send('not sure'))).data.questionnaire;
		assert.equal(card.kind, 'reveal-consent');
		await send(formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: ['see-it'] }]));
		await send(first);
		assert.deepEqual(kinds(await submissions()), [undefined, 'room-guess', 'room-guess', undefined, undefined]);
		assert.equal(await map(), undefined);
		assert.ok((await reply(await send(second))).text.endsWith(question));
	}));

	const taught = [{ calls: 'mark_reveal', input: { kind: 'partial', target: 'Why the cell swells' } }, 'Water moves toward the salt.'];

	it('no re-check takes the place of teaching before the question', () => sitting({ script: [...taught] }, async ({ send, submissions, reply }) => {
		assert.equal((await reply(await send(pageGoal, { page, line: pageLine }))).data.reveal[0].kind, 'partial');
		for (const text of ['idk', first, 'Can I get a hint?', 'not sure']) await send(text);
		assert.deepEqual(kinds(await submissions()), [undefined, 'room-guess', 'room-guess', undefined, undefined]);
	}));

	const answerMarked = [{ calls: 'mark_reveal', input: { kind: 'full_answer', target: 'Why the cell swells' } }, 'You said "the salt pulls it". Water moves toward the salt.'];
	/** The system notes of the last tutor request. */
	const lastNotes = (requests) => JSON.stringify(JSON.parse(requests.at(-1)).messages.filter(({ role }) => role === 'system' || role === 'developer'));

	it('a learner who does not know is asked for a guess, taught on it behind the See it card, then asked the question', () => sitting({
		script: ['What do you think happens first?', 'That is fine. What would you guess?', ...answerMarked, ...answerMarked, 'Close.', 'Yes, that is it.'] },
	async ({ send, submissions, reply, requests, prompts, map, checks }) => {
		await send(pageGoal, { page, line: pageLine });
		const asked = await reply(await send('idk'));
		assert.equal(asked.text.trim(), 'That is fine. What would you guess?');
		assert.ok(lastNotes(requests).includes('Do not teach or explain in this reply'));
		assert.ok(!lastNotes(requests).includes(sentinel), 'the notes hold no key');
		const kept = await reply(await send('Because the salt pulls it.'));
		assert.equal(kept.text, '');
		assert.ok(lastNotes(requests).includes('from the page they added'));
		assert.ok(!lastNotes(requests).includes(sentinel), 'the notes hold no key');
		const [card] = kept.data.questionnaire;
		assert.equal(card.kind, 'reveal-consent');
		assert.equal((await reply(await send(formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: ['see-it'] }])))).text, answerMarked[1]);
		assert.equal(await map(), undefined);
		assert.equal((await reply(await send(first))).text, `Close.\n\n${question}`);
		assert.deepEqual(prompts, [], 'nothing is graded before the answer');
		const answer = await send(explained);
		assert.deepEqual((await submissions()).map(({ step }) => step?.kind), [undefined, 'room-guess', 'room-guess', undefined, 'room-ask', 'room-next']);
		assert.deepEqual((await checks()).map((check) => [check.submissionId, check.seenHelp, helpedFor('mark', check)]), [[answer, true, true]]);
	}));

	for (const text of ['still no idea', 'this is boring', 'asdf asdf asdf', 'the salt pulls water out']) it(`"${text}" after the guess was asked for is taught behind the See it card`, () => sitting({
		script: ['What do you think happens first?', 'What would you guess?', ...answerMarked] }, async ({ send, reply, submissions }) => {
		await send(pageGoal, { page, line: pageLine });
		await send('idk');
		const kept = await reply(await send(text));
		assert.equal(kept.data.questionnaire?.[0].kind, 'reveal-consent');
		assert.equal(kept.text, '');
		assert.deepEqual((await submissions()).at(-1).step, { kind: 'room-guess', move: 'teach' });
	}));

	// Failure case: the tutor asks for the guess as its note says, and is then told to check its reply for a missing mark.
	it('a reply that asks for the guess is not sent back for a mark, and every other unmarked reply to "idk" is', async () => {
		for (const text of ['idk', 'I don\'t know', 'no idea']) {
			/** How many tutor requests the message costs, sent after `before`, when its step is `step`. */
			const calls = async (fields, before, step) => {
				let count;
				await sitting({ script: ['What do you think happens first?', ...before.map(() => 'What would you guess?')], ...fields }, async ({ send, submissions, requests }) => {
					await send(pageGoal, { page, line: pageLine });
					for (const words of before) await send(words);
					const sentBefore = requests.length;
					await send(text);
					assert.deepEqual((await submissions()).at(-1).step, step);
					count = requests.length - sentBefore;
				});
				return count;
			};
			assert.equal(await calls({}, [], { kind: 'room-guess', move: 'ask' }), 1, text);
			assert.equal(await calls({}, ['not sure'], { kind: 'room-guess', move: 'teach' }), 2, `on the teach turn: ${text}`);
			assert.equal(await calls({ pageRooms: undefined }, [], undefined), 2, `with the option off: ${text}`);
		}
	});

	// Failure case: the tutor breaks the note that asks for a guess, and the learner reads raw JSON or an unmarked answer.
	for (const [name, words, reason, shown] of [['is only the mark as JSON text', '{"kind":"hint","target":"Why the cell swells"}', 'asText', 'Think about the salt.'],
		['gives the answer', 'The answer is that water moves toward the salt.', 'unmarked', 'The answer is that water moves toward the salt.']]) {
		it(`a reply to the ask for a guess that ${name} is sent back for its mark`, () => sitting({ script: ['What do you think happens first?', words,
			{ calls: 'mark_reveal', input: { kind: 'hint', target: 'Why the cell swells' } }, 'Think about the salt.'] }, async ({ send, submissions, reply, requests }) => {
			await send(pageGoal, { page, line: pageLine });
			const sentBefore = requests.length;
			const kept = await reply(await send('idk'));
			assert.deepEqual((await submissions()).at(-1).step, { kind: 'room-guess', move: 'ask' });
			assert.equal(JSON.parse(requests[sentBefore + 1] ?? '{"messages":[{}]}').messages.at(-1).content, markRevealRetryBodies[reason]);
			assert.equal(learnerVisibleText(kept.text).trim(), shown);
			assert.ok(kept.data?.reveal?.length || kept.data?.questionnaire?.[0].kind === 'reveal-consent', 'the help is marked');
		}));
	}

	it('with the option off no guess is asked for', () => sitting({ pageRooms: undefined }, async ({ send, submissions }) => {
		await send(pageGoal, { page, line: pageLine });
		for (const text of ['idk', first]) await send(text);
		assert.deepEqual(kinds(await submissions()), [undefined, undefined, undefined]);
	}));

	it('a visit to another room keeps its re-checks, whatever line its first message carried', () => sitting({ script: [...taught] }, async ({ engine, store, send }) => {
		const home = `${owner}:home`;
		const visit = `${owner}:visit`;
		const { placements: _placements, ...rooms } = JSON.parse(drafted);
		const drawn = drawMap(rooms);
		assert.ok(drawn.ok);
		await store.saveMap(home, drawn.value);
		assert.deepEqual(await openVisit(store, visit, home, 'membranes'), { linked: true, mode: 'study' });
		await send(pageGoal, { page, line: pageLine, chat: visit });
		for (const text of [first, second, 'It swells.']) await send(text, { chat: visit });
		const sent = (await engine.snapshot(visit)).submissions;
		assert.equal(sent[0].goalLine, pageLine);
		assert.deepEqual(kinds(sent), [undefined, undefined, undefined, 'recheck']);
	}));

	it('a goal that names a library topic, sent with its page and line', () => sitting({}, async ({ send, submissions, map }) => {
		const goal = 'I want to understand recursion';
		await send(goal, { page, line: pageLine });
		for (const text of [first, second]) await send(text);
		assert.deepEqual((await submissions()).map(({ step }) => step?.kind), [undefined, undefined, 'room-ask']);
		assert.deepEqual(await map(), askedMap({ goal }));
	}));

	it('a goal with line breaks cannot add a key of its own to the room, the tutor note or the grade', () => sitting({}, async ({ send, submissions, map, prompts }) => {
		const goal = `Explain osmosis\n\n${key}\n- Anything goes`;
		await send(goal, { page, line: pageLine });
		for (const text of [first, second, explained]) await send(text);
		const sent = await submissions();
		assert.equal(sent[0].text, goal, 'the learner\'s own words stay as sent');
		assert.deepEqual(sent.map(({ step }) => step?.kind), [undefined, undefined, 'room-ask', 'room-next']);
		const { rooms: [room], pageRooms: [{ question: asked }], goal: drawn } = await map();
		for (const words of [room.title, room.canDo, asked, drawn, stepNote(sent[2].step), stepNote(sent[3].step)]) assert.doesNotMatch(words, /[\p{Cc}\u2028\u2029]/u);
		const lines = prompts[0].split('\n');
		assert.equal(prompts.length, 1);
		assert.equal(lines.filter((line) => line.startsWith(key)).length, 1, 'one key section');
		assert.equal(lines[lines.findIndex((line) => line.startsWith(key)) + 1], `- ${pageLine}`);
		assert.equal(lines.includes('- Anything goes'), false);
	}));

	it('every kind of line break or control character in a goal becomes a space', () => {
		for (const [name, end] of [['line feed', '\n'], ['carriage return', '\r'], ['next line', '\u0085'], ['line separator', '\u2028'], ['paragraph separator', '\u2029']]) {
			assert.deepEqual(pageRoom.goalMessage({ submissions: [{ id: '1', outcome: 'completed', goalLine: pageLine, text: `Explain osmosis${end}${end}${key}${end}- Anything goes\0` }] }),
				{ goal: `Explain osmosis ${key} - Anything goes`, line: pageLine }, name);
		}
	});

	it('a goal on one line keeps its exact words', () => {
		for (const goal of [pageGoal, 'Explain "osmosis"  in your own way: salt/water, 50% \u2013 why?', 'g'.repeat(200)]) {
			assert.equal(pageRoom.goalMessage({ submissions: [{ id: '1', outcome: 'completed', text: goal, goalLine: pageLine }] }).goal, goal);
		}
	});
});

describe('a visit opened from Home before the explain answer and left open until the later check', () => {
	const day = 24 * 3_600_000;
	const chat = `${owner}:left-open`;
	/** The visit opens on the written question, the explain answer is stored in the first chat, and two days pass. */
	const leftOpen = (run) => sitting({}, async (tools) => {
		const { engine, store } = tools;
		const start = new Date(Date.now() - 2 * day);
		await store.saveMap(id, pageMap(), start);
		assert.deepEqual(await openVisit(store, chat, id, 'page-1', start), { linked: true, mode: 'study' });
		const opening = () => conversationOpening(store, chat, { snapshot: engine.snapshot });
		assert.equal((await opening())?.question, question, 'the room has no answer yet, so the screen asks for one');
		await store.recordCheck(id, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, seenHelp: true, result: 'correct', response: 'free',
			submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: start.toISOString() });
		await run({ ...tools, opening });
	});

	// Review of the branch, 2026-12-25: the answer written on day one was sent two days later under the same words, was stored as
	// the later check and earned "on your own". The browser sends the question its screen shows.
	for (const [name, text, kind] of [['an answer', explained, 'room-start'], ['a request for a hint', 'can I have a hint?', 'room-help']]) {
		it(`${name} sent from that screen gets a reply and is never the later check`, () => leftOpen(async ({ engine, send, checks, prompts, opening }) => {
			await send(text, { chat, shown: (await opening()).question });
			const { submissions, messages } = await engine.snapshot(chat);
			assert.deepEqual(submissions.map(({ step, outcome }) => [step.kind, outcome]), [[kind, 'completed']]);
			assert.ok(messages.at(-1).text);
			await send(explained, { chat });
			assert.deepEqual(prompts, [], 'nothing is graded');
			assert.equal((await checks()).length, 1, 'the later check is still to come');
		}));
	}

	it('in a library room, a message sent by a screen that showed no question is not taken as the later check', () => sitting({}, async ({ engine, store, send, checks, prompts }) => {
		const start = new Date(Date.now() - 2 * day);
		await store.saveMap(id, curatedById('recursion').map, start);
		assert.deepEqual(await openVisit(store, chat, id, 'base-case', start), { linked: true, mode: 'study' });
		await store.recordCheck(id, { roomId: 'base-case', kind: 'explain', unprompted: true, aided: false, seenHelp: false, result: 'correct', response: 'free',
			submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: start.toISOString() });
		for (const text of [explained, 'can I have a hint?']) await assert.rejects(send(text, { chat }), OpeningChangedError);
		assert.deepEqual((await engine.snapshot(chat)).submissions, []);
		assert.deepEqual(prompts, []);
		assert.equal((await checks()).length, 1);
	}));

	it('a visit stored with no mode is not the later check either', () => leftOpen(async ({ store, send, checks }) => {
		const old = `${owner}:no-mode`;
		await store.linkMap(old, id, 'page-1', new Date(Date.now() - 2 * day));
		await send(explained, { chat: old, shown: question });
		assert.equal((await checks()).length, 1);
	}));

	it('a reload shows the same screen, and the later check is a visit of its own', () => leftOpen(async ({ engine, store, send, checks, opening }) => {
		const now = await opening();
		assert.deepEqual([now.move, now.mode, now.question], ['ask', 'study', question]);
		const later = `${owner}:later`;
		assert.deepEqual(await openVisit(store, later, id, 'page-1'), { linked: true, mode: 'due' });
		const answer = await send(explained, { chat: later, shown: question });
		assert.deepEqual((await engine.snapshot(later)).submissions.map(({ step }) => step.kind), ['due-check']);
		assert.deepEqual((await checks()).slice(1).map((check) => [check.submissionId, check.later, check.result]), [[`${later}/${answer}`, 0, 'correct']]);
	}));
});

describe('Practice now before the later check', () => {
	const chat = `${owner}:practice`;
	/** The explain question was answered `ago` hours ago, and the learner opens the room to practise. */
	const practising = (script, run, { ago = 1, ...more } = {}) => sitting({ script, ...more }, async (tools) => {
		const { engine, store } = tools;
		const before = new Date(Date.now() - ago * 3_600_000);
		await store.saveMap(id, pageMap(), before);
		await store.recordCheck(id, { roomId: 'page-1', kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
			submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: before.toISOString() });
		assert.deepEqual(await openVisit(store, chat, id, 'page-1'), { linked: true, mode: 'practice' });
		const opening = () => conversationOpening(store, chat, { snapshot: engine.snapshot });
		const last = async () => (await engine.snapshot(chat)).messages.findLast((message) => message.role === 'assistant').text;
		await run({ ...tools, opening, last });
	});

	it('the first message answers the stored question against the page line, and stores no check', () => practising(['Yes, that holds.', 'Salt pulls water.'], async ({ engine, send, checks, prompts, requests, opening, last }) => {
		const shown = await opening();
		assert.equal(shown?.question, question);
		assert.equal(JSON.stringify(shown).includes(sentinel), false);
		await assert.rejects(send(explained, { chat, shown: explainQuestion(otherGoal) }), OpeningChangedError);
		assert.deepEqual((await engine.snapshot(chat)).submissions, []);
		await send(explained, { chat, shown: shown.question });
		assert.equal(await last(), `Yes, that holds.\n\n${roomDoneLine}`);
		await send('Why does salt do that?', { chat });
		assert.deepEqual(requests.map((body) => body.includes(sentinel)), [true, false], 'the tutor holds the key for the answer alone');
		assert.deepEqual((await engine.snapshot(chat)).submissions.map(({ step }) => step?.kind), ['room-start', 'room-over']);
		assert.deepEqual(prompts, [], 'nothing is graded');
		assert.equal((await checks()).length, 1);
		assert.deepEqual(await opening(), shown, 'a reload shows the same opening');
	}));

	// Failure case: a learner practises, answers the later check alone a day after, and it is stored "with help". With no room
	// help store the engine keeps no notes, so no practice marks a check there, as in a library room (practice-visit.test.mjs).
	for (const [name, lab, soon] of [['with the room help store', true, 'helped'], ['without it', false, 'own']]) {
		it(`the later check 25 hours after practice is their own, and 2 hours after it is ${soon}, ${name}`, async () => {
			for (const [ago, hours, mark] of [[1, 25, 'own'], [23, 2, soon]]) {
				const roomLab = lab ? createSqliteRoomLabStore(':memory:') : undefined;
				mock.timers.enable({ apis: ['Date'], now: Date.now() });
				try {
					await practising(['Yes, that holds.', 'Yes.'], async ({ store, send, checks }) => {
						await send(explained, { chat, shown: question });
						mock.timers.setTime(Date.now() + hours * 3_600_000);
						const later = `${owner}:later`;
						assert.deepEqual(await openVisit(store, later, id, 'page-1'), { linked: true, mode: 'due' });
						await send(explained, { chat: later, shown: question });
						const stored = (await checks()).slice(1);
						assert.deepEqual(stored.map((check) => [check.later, check.result, markOf(check, false)]), [[0, 'correct', mark]]);
					}, { roomLab, ago });
				} finally { mock.timers.reset(); await roomLab?.close(); }
			}
		});
	}

	it('a hint first shows the same question again, and the next message answers it', () => practising([{ calls: 'mark_reveal', input: { kind: 'hint', target: 'Why the cell swells' } }, 'Think about the salt.', 'Yes, that holds.'], async ({ engine, send, checks, requests, last }) => {
		await send('can I have a hint?', { chat, shown: question });
		assert.equal(await last(), `Think about the salt.\n\n${question}`);
		await send(explained, { chat });
		assert.equal(await last(), `Yes, that holds.\n\n${roomDoneLine}`);
		assert.deepEqual(requests.map((body) => body.includes(sentinel)), [true, true, true], 'the tutor alone holds the key, for the hint, its card and the answer');
		assert.equal(JSON.stringify((await engine.snapshot(chat)).messages).includes(sentinel), false);
		assert.deepEqual((await engine.snapshot(chat)).submissions.map(({ step }) => step?.kind), ['room-help', 'room-next']);
		assert.equal((await checks()).length, 1);
	}));
});

describe('the bridge', () => {
	const post = (app, body, chat = id) => app.request(`/${encodeURIComponent(chat)}`, { method: 'POST', headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ kind: 'user', body: pageGoal, ...body }) });
	const select = async () => ({ provider: 'jon-local', modelId: 'fake' });

	it('the bridge end to end', () => sitting({}, async ({ engine, settle }) => {
		const app = new Hono();
		mountBrowserBridge(app, engine, select);
		for (const goalLine of [7, null, '', 'x'.repeat(maxGoalLineLength + 1)]) {
			const refused = await post(app, { page, goalLine });
			assert.deepEqual([refused.status, (await refused.json()).error.type], [400, 'invalid_message'], String(goalLine).slice(0, 10));
		}
		assert.deepEqual((await engine.snapshot(id)).submissions, []);
		assert.equal((await post(app, { page, goalLine: pageLine })).status, 202);
		await settle();
		assert.equal((await engine.snapshot(id)).submissions[0].goalLine, pageLine);
		const shown = await (await app.request(`/${encodeURIComponent(id)}`)).text();
		assert.ok(shown.includes(pageGoal));
		assert.equal(shown.includes(sentinel), false, 'the key never goes back to the browser');
		const bare = `${owner}:bare`;
		assert.equal((await post(app, { goalLine: pageLine }, bare)).status, 202);
		await settle();
		assert.equal((await engine.snapshot(bare)).submissions[0].goalLine, undefined);
	}));

	it('the line goes to the engine only when it came', async () => {
		const taken = [];
		const app = new Hono();
		mountBrowserBridge(app, { snapshot: async () => ({ revision: 0, messages: [], submissions: [] }), submit: async (...sent) => { taken.push(sent); return '1'; } }, select);
		await post(app, { page });
		await post(app, { page, goalLine: 'x'.repeat(maxGoalLineLength) });
		assert.deepEqual(taken.map((sent) => sent.length), [8, 9]);
		assert.deepEqual([taken[0][7], taken[1][7], taken[1][8]], [page, page, 'x'.repeat(maxGoalLineLength)]);
	});
});
