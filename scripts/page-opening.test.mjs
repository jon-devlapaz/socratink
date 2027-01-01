import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatQuestionnaireAnswers } from '../src/questionnaire.ts';
import { consentChoice, withRevealConsent } from '../src/server/durable/reveal-consent.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { helpedFor } from '../src/learning/help.ts';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { shortPrompt } from '../src/learning/short-tutor.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture, pageGoal, pageLine, pageSnapshot, pageText, sentinel } from './page-room-fixture.mjs';

// First-encounter walk, 2026-12-30: the tutor of a page goal's first messages promised a course of five topics, then the app asked
// one question and ended, in another tutor's voice. Failure case: with `shortOpening` on, one of those messages goes to the other
// tutor, the short one is not told what the app does next, or the first answer passes for the learner's own work.
const owner = 'learner-page';
const id = `${owner}:opening`;
const page = { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Osmosis.txt', text: pageText };
const question = explainQuestion(pageGoal);
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });

function sitting({ script, ...extra }, run) {
	return engineFixture({ script, judge: (prompt) => prompt.startsWith('You plan') ? '{"skip": true}' : right }, async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const config = { ...options, skillMap: store, curatedMaps: true, pageRooms: true, roomTutor: true, shortOpening: true, ...extra };
		let engine = await openEngine(config);
		const restart = async (shortOpening) => { await engine.close(); engine = await openEngine({ ...config, shortOpening }); };
		const send = async (text, first, line = pageLine) => {
			const before = requests.length;
			const submission = await engine.submit(id, text, undefined, undefined, undefined, undefined, undefined, first && page, first ? line : undefined);
			await settle();
			const state = await engine.snapshot(id);
			const asked = requests.slice(before).map((body) => JSON.parse(body));
			return { submission, asked, system: String(asked[0]?.messages[0].content), state, sent: state.submissions.at(-1),
				reply: state.messages.findLast((message) => message.role === 'assistant')?.text };
		};
		try { await run({ send, store, engine, restart, settle, requests }); } finally { await engine.close(); await store.close(); }
	});
}
const byShort = ({ asked, system, sent }) => {
	assert.equal(asked.length, 1, 'one plain call');
	assert.ok(system.startsWith(shortPrompt));
	assert.equal(asked[0].tools, undefined);
	assert.equal(sent.short, true);
};

test('one tutor from the goal to the ending, told at each message what the app does next', () => sitting({}, async ({ send, store }) => {
	const goal = await send(pageGoal, true);
	byShort(goal);
	assert.match(goal.system, /first message/u);
	assert.match(goal.system, /from a page they added/u, 'a goal with a page is not told that Socratink wrote its key');
	assert.ok(goal.system.includes(pageGoal) && goal.system.includes(sentinel));
	assert.ok(JSON.stringify(goal.asked[0].messages.at(-1)).includes('A cell sits in water.'), 'it has the page');
	const guess = await send('The water goes in, I think.');
	byShort(guess);
	assert.match(guess.system, /has not asked its question yet/u);
	const second = await send('Because the salt pulls it.');
	byShort(second);
	assert.ok(second.system.includes(`Under your reply the app asks: "${question}"`));
	assert.ok(second.reply.endsWith(question));
	const answer = await send('Water crosses toward the saltier side, which is inside the cell, so it swells.');
	byShort(answer);
	assert.match(answer.system, /Their answer is marked: right\./u);
	assert.deepEqual((await store.mapChecks(id, [owner])).map((check) => [check.submissionId, check.result, helpedFor('mark', check)]), [[answer.submission, 'correct', true]]);
}));

const press = (turn, choice) => {
	const card = turn.state.messages.at(-1).data?.questionnaire?.[0];
	assert.equal(card?.kind, 'reveal-consent');
	assert.equal(turn.reply, '');
	return formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: [choice] }]);
};

test('a learner who does not know is asked for a guess, then taught, and the teaching is marked as help', () => sitting({}, async ({ send }) => {
	await send(pageGoal, true);
	const stuck = await send("I don't know");
	byShort(stuck);
	assert.match(stuck.system, /one-line guess/u);
	const held = await send('maybe the salt?');
	byShort(held);
	assert.match(held.system, /this reply teaches/u);
	const taught = await send(press(held, 'see-it'));
	byShort(taught);
	assert.match(taught.system, /See it/u);
	assert.deepEqual(taught.state.messages.at(-1).data?.reveal, [{ kind: 'full_answer' }]);
	const ask = await send('so it goes where the salt is');
	const next = await send('and it keeps going in');
	assert.ok([ask, next].some(({ reply }) => reply.endsWith(question)));
}));

test('off, or with no line for the goal, the other tutor opens the chat', async () => {
	await sitting({ shortOpening: undefined }, async ({ send }) => {
		const goal = await send(pageGoal, true);
		assert.equal(goal.system.startsWith(shortPrompt), false);
		assert.equal(goal.sent.short, undefined);
	});
	await sitting({}, async ({ send }) => {
		const goal = await send('Say why tides come twice a day', true, 'This line is on no page of theirs at all.');
		assert.equal(goal.system.startsWith(shortPrompt), false);
		assert.equal((await send('the moon?')).sent.short, undefined);
	});
});


test('after a guess request, Try once more gets only a question, never the withheld answer', () => sitting({
	script: ['Guess?', 'One guess?', 'Secret explanation.', 'The answer is wrong.', 'What would you expect?'],
}, async ({ send }) => {
	await send(pageGoal, true);
	await send('idk');
	const held = await send('hang on a minute');
	assert.ok(!JSON.stringify(project(id, held.state)).includes('Secret explanation.'));
	const retry = await send(press(held, 'try-once-more'));
	assert.equal(retry.reply, 'What would you expect?');
	assert.ok(!JSON.stringify(retry.asked).includes('Secret explanation.'));
	assert.equal(retry.state.messages.at(-1).data?.reveal, undefined);
	byShort(await send('Maybe the water goes in.'));
}));

for (const [words, kind] of [['Can I get a hint?', 'hint'], ['just tell me', 'full_answer'], ['What is a membrane?', 'partial']]) {
	test(`the browser gets the help label for “${words}” but not for the goal`, () => sitting({}, async ({ send }) => {
		const goal = await send(pageGoal, true);
		assert.equal(goal.state.messages.at(-1).data?.reveal, undefined);
		const turn = await send(words);
		byShort(turn);
		assert.equal(project(id, turn.state).messages.at(-1).parts.find((item) => item.type === 'data-reveal')?.data.kind, kind);
	}));
}

for (const enabled of [false, true]) test(`a failed opening does not choose the tutor after restart with shortOpening=${enabled}`, () => sitting({
	shortOpening: !enabled, script: [{ fails: true }],
}, async ({ send, restart }) => {
	assert.equal((await send(pageGoal, true)).sent.outcome, 'failed');
	await restart(enabled);
	const retry = await send(pageGoal);
	assert.equal(retry.sent.short === true, enabled);
	assert.equal((await send('idk')).sent.short === true, enabled);
}));

test('after Stop, a different goal without a line keeps its own tutor even at a recheck', () => sitting({ script: [
	{ holds: 'First words' }, { calls: 'mark_reveal', input: { kind: 'partial', target: 'Why the Moon looks different' } }, 'Half is lit.',
] }, async ({ engine, send, settle }) => {
	const first = await engine.submit(id, pageGoal, undefined, undefined, undefined, undefined, undefined, page, pageLine);
	const until = Date.now() + 10000;
	while (!(await engine.snapshot(id)).messages.some((message) => message.role === 'assistant' && message.text)) {
		assert.ok(Date.now() < until, 'the first reply started');
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	await engine.abort(id, first);
	await settle();
	const changed = await send('Why does the Moon change shape?');
	assert.equal(changed.sent.short, undefined);
	await send('The Moon looks different each day.');
	await send('Maybe it moves.');
	const check = await send('We see a different part of it.');
	assert.equal(check.sent.step.kind, 'recheck');
	assert.equal(check.sent.short, undefined);
	assert.equal(check.sent.outcome, 'completed');
}));

test('a question asking for the answer is not an ordinary side question, and waits for clear consent', () => sitting({}, async ({ send }) => {
	await send(pageGoal, true);
	const held = await send("What's the answer?");
	const shown = await send(press(held, 'see-it'));
	assert.deepEqual(shown.state.messages.at(-1).data.reveal, [{ kind: 'full_answer' }]);
}));

test('a request to be told after one try is not itself another try', () => sitting({}, async ({ send }) => {
	await send(pageGoal, true);
	await send('It gets bigger.');
	const help = await send('tell me');
	assert.equal(help.sent.step, undefined);
	press(help, 'see-it');
}));

// Send again must repeat the verified choice, not count its card text as a second try and open the written question.
for (const button of ['see-it', 'try-once-more']) for (const outcome of ['failed', 'aborted']) {
	test(`Send again preserves ${button} after ${outcome}, including across a restart`, () => sitting({
		script: ['What happens?', 'Your guess?', 'Hidden words.', outcome === 'failed' ? { fails: true } : { holds: 'Starting' },
			button === 'see-it' ? 'Water crosses the membrane.' : 'What would you expect?'],
	}, async ({ engine, send, restart, settle, requests }) => {
		await send(pageGoal, true);
		await send('idk');
		const held = await send('the salt draws it in');
		const choice = press(held, button);
		const before = requests.length;
		const submission = await engine.submit(id, choice);
		if (outcome === 'aborted') {
			const until = Date.now() + 10000;
			while (requests.length === before) {
				assert.ok(Date.now() < until, 'the model received the choice');
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
			await engine.abort(id, submission);
		}
		await settle();
		assert.equal((await engine.snapshot(id)).submissions.at(-1).outcome, outcome);
		await restart(true);
		const retry = await send(choice);
		assert.equal(retry.sent.outcome, 'completed');
		assert.equal(retry.sent.step?.kind === 'room-ask', false);
		assert.ok(!JSON.stringify(retry.asked).includes('Hidden words.'));
		if (button === 'see-it') {
			assert.match(retry.system, /They pressed See it/u);
			assert.equal(retry.reply, 'Water crosses the membrane.');
			assert.deepEqual(retry.state.messages.at(-1).data.reveal, [{ kind: 'full_answer' }]);
		} else {
			assert.equal(retry.sent.tryOnceMore, true);
			assert.equal(retry.reply, 'What would you expect?');
		}
	}));
}

test('only uninterrupted identical presses can use the original choice, never a changed or completed turn', () => {
	const reveal = { reply: 'Hidden answer.', data: { reveal: [{ kind: 'full_answer' }] } };
	const projectChoices = (...turns) => {
		const state = pageSnapshot({ ...reveal, text: 'My guess' }, ...turns);
		for (const [at, turn] of turns.entries()) if (turn.page) state.messages[2 * (at + 1)].metadata = { page: turn.page };
		return withRevealConsent(state, new Set(state.submissions.map(({ id }) => id)));
	};
	const state = projectChoices();
	const see = press({ state, reply: '' }, 'see-it');
	const retry = press({ state, reply: '' }, 'try-once-more');
	const failed = { text: see, outcome: 'failed' };
	const stopped = { text: see, outcome: 'aborted' };
	const shown = (...turns) => projectChoices(...turns, { ...reveal, text: see }).messages.at(-1).text;
	assert.equal(consentChoice(projectChoices(failed, stopped), see), 'see-it');
	assert.equal(shown(failed, stopped), reveal.reply);
	assert.equal(consentChoice(projectChoices(failed), retry), undefined);
	assert.equal(consentChoice(projectChoices(failed), `${see} `), undefined);
	for (const changed of [{ ...failed, text: retry }, { ...failed, text: 'New idea' }, { ...failed, page: { id: 'new', name: 'New document' } }, { text: see, reply: 'Done' }]) {
		const interrupted = projectChoices(failed, changed);
		assert.equal(consentChoice(interrupted, see), undefined);
		assert.equal(shown(failed, changed), '');
	}
});
