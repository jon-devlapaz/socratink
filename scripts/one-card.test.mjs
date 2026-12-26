import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { formatQuestionnaireAnswers } from '../src/questionnaire.ts';
import { ConversationMovedError, openEngine } from '../src/server/durable/engine.ts';
import { mountOneCardRoute } from '../src/server/one-card-route.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { engineFixture } from './page-room-fixture.mjs';

// The one-card trial (Jon, 2026-12-26). Failure cases: a first visit opens as study, so the first card earns credit; the
// trial touches the learner's real Recursion map; a card loses, moves or relabels the learner's words; help reads as their
// own work; the next question is a second question on the same card; another learner's cards show.
const learner = 'learner-card';
const curated = curatedFor('recursion');
const [countdown, listSum] = curated.checks.get('base-case').map((check) => check.prompt);
const right = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });

function sitting(script, run) {
	return engineFixture({ script, judge: () => right }, async ({ options, settle, prompts }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true });
		const app = new Hono();
		mountOneCardRoute(app, { store, engine, sessionPeople: async (c) => (c.req.header('people') ?? learner).split(',') });
		mountSkillMapRoute(app, store);
		const ask = async (method, people = learner) => (await (await app.request(`/${encodeURIComponent(`${people.split(',')[0]}:one-card`)}/one-card`, { method, headers: { people } })).json()).cards;
		const send = async (card, text) => { await engine.submit(card.id, text); await settle(); return (await ask('GET')).find((each) => each.id === card.id); };
		try { await run({ app, store, engine, settle, prompts, send, open: (people) => ask('POST', people), read: (people) => ask('GET', people) }); }
		finally { await engine.close(); await store.close(); }
	});
}
const consent = { calls: 'mark_reveal', input: { kind: 'full_answer', target: 'the base case' } };

describe('one card', () => {
	it('a first visit opens the countdown question as practice, and the answer stores no check and leaves the real map alone', () =>
		sitting(['You named the stop: "check whether n is zero". That holds.'], async ({ store, open, send, prompts }) => {
			const home = curatedHomeId(learner, 'recursion');
			await store.saveMap(home, curated.map);
			assert.equal((await openVisit(store, `${learner}:room`, home, 'base-case')).mode, 'study', 'the app\'s own first visit is study');
			const [card] = await open();
			assert.deepEqual([card.question, card.state, card.turns], [countdown, 'open', []]);
			assert.equal(await store.linkMode(card.id, [learner]), 'practice');
			const words = 'It must check whether n is zero.\n\nIf not,  it never stops.';
			const done = await send(card, words);
			assert.deepEqual([done.state, done.turns], ['finished', [{ kind: 'answer', words, reply: 'You named the stop: "check whether n is zero". That holds.' }]], 'their exact words, and the reply without the next question');
			assert.equal(prompts.filter((prompt) => prompt.startsWith('You grade')).length, 0, 'no grade is asked for');
			assert.deepEqual(await store.mapChecks(home, [learner]), []);
			assert.deepEqual(await store.mapChecks(`${learner}:one-card`, [learner]), []);
			assert.deepEqual((await store.listMaps([learner])).filter((map) => !map.archived).map((map) => map.id ?? map.conversationId), [home], 'Your maps lists no card map');
		}));

	it('an unfinished card is the one that opens again, also from two tabs at once, and a finished one gives a new card with another question', () =>
		sitting(['That holds.'], async ({ open, read, send }) => {
			assert.deepEqual(await read(), []);
			const [[one], [two]] = await Promise.all([open(), open()]);
			assert.equal(one.id, two.id);
			assert.equal((await open()).length, 1);
			await send(one, 'It must check whether n is zero, or it never stops.');
			const [again] = await Promise.all([open(), open()]);
			assert.deepEqual(again.map((card) => [card.question, card.state]), [[countdown, 'finished'], [listSum, 'open']]);
			assert.equal((await read()).length, 2);
		}));

	it('"I don\'t know yet" is explained at once and finishes the card, as help and not as an answer', () =>
		sitting(['A base case is the input the function answers without calling itself.'], async ({ open, send }) => {
			const [card] = await open();
			const done = await send(card, 'I don’t know yet');
			assert.deepEqual([done.state, done.turns], ['finished', [{ kind: 'help', words: 'I don’t know yet', reply: 'A base case is the input the function answers without calling itself.' }]]);
			assert.equal((await open()).at(-1).question, listSum);
		}));

	it('a hint keeps the question open, and the answer after it is marked with help', () =>
		sitting(['Think about the smallest n.', { calls: 'mark_reveal', input: { kind: 'hint', target: 'the base case' } }, 'That holds.'], async ({ open, send }) => {
			const [card] = await open();
			const hinted = await send(card, 'Can I get a hint?');
			assert.deepEqual([hinted.state, hinted.turns], ['open', [{ kind: 'help', words: 'Can I get a hint?', reply: 'Think about the smallest n.' }]]);
			const done = await send(card, 'It checks for zero first.');
			assert.equal(done.state, 'finished');
			assert.deepEqual(done.turns[1], { kind: 'answer', words: 'It checks for zero first.', withHelp: true, reply: 'That holds.' });
		}));

	it('a kept-back answer waits for the learner: See it explains and finishes, Try once more leaves the question open', async () => {
		const reveal = 'The base case is n == 0. Each call takes one away, so it reaches zero and returns there with no further call at all.';
		const wrong = 'It checks that n is even.';
		for (const [value, script, state, turns] of [
			['see-it', [consent, reveal, `Your answer went wrong at even. ${reveal} ${reveal}`], 'finished', 2],
			['try-once-more', [consent, reveal, 'Have another go at it.'], 'open', 2],
		]) await sitting(script, async ({ open, send }) => {
			const [card] = await open();
			const kept = await send(card, wrong);
			assert.equal(kept.state, 'choosing');
			assert.deepEqual(kept.turns, [{ kind: 'answer', words: wrong }], 'nothing of the kept-back reply is sent');
			assert.ok(!JSON.stringify(kept).includes('n == 0'));
			const next = await send(card, formatQuestionnaireAnswers(kept.choice, [{ name: kept.choice.items[0].name, values: [value] }]));
			assert.equal(next.state, state, value);
			assert.equal(next.turns.length, turns);
			assert.equal(next.turns[1].kind, value === 'see-it' ? 'help' : 'again', 'an invitation to try again is not help');
			assert.equal(next.turns[1].words, undefined, 'a press shows no words the learner did not write');
			assert.ok(next.turns[1].reply);
		});
	});

	it('a reply that fails gives the words back and leaves the card open', () =>
		sitting([{ fails: true }], async ({ open, send }) => {
			const [card] = await open();
			const failed = await send(card, 'It checks for zero.');
			assert.deepEqual([failed.state, failed.turns, failed.unsent], ['open', [], 'It checks for zero.']);
		}));

	it('a reply on its way is named, with the learner\'s words on the card', () =>
		sitting([{ holds: 'You named' }], async ({ open, read, engine }) => {
			const [card] = await open();
			const submission = await engine.submit(card.id, 'It checks for zero.');
			const [waiting] = await read();
			assert.deepEqual([waiting.state, waiting.pending, waiting.turns], ['replying', submission, [{ kind: 'answer', words: 'It checks for zero.' }]]);
			await engine.abort(card.id, submission);
		}));

	it('a visit to the trial map that this route did not make is no card, and an ordinary visit to it is refused', () =>
		sitting(['That holds.'], async ({ app, store, open, read, send }) => {
			const home = `${learner}:one-card`;
			const [card] = await open();
			await send(card, 'It checks for zero.');
			for (const [id, mode] of [[`${learner}:study`, 'study'], [`${home}-9`, 'study'], [`${learner}:other`, 'practice']]) await store.linkMap(id, home, 'base-case', new Date(), mode);
			assert.deepEqual((await read()).map((each) => each.id), [card.id], 'an answer on one of those could earn a check');
			for (const from of [home, card.id]) {
				const response = await app.request(`/${encodeURIComponent(`${learner}:fresh`)}/map/link`, { method: 'POST', body: JSON.stringify({ from, roomId: 'base-case' }), headers: { 'content-type': 'application/json' } });
				assert.equal(response.status, 400, from);
			}
			assert.equal(await store.linkMode(`${learner}:fresh`, [learner]), undefined);
		}));

	it('words written before another tab answered are refused, not stored against the next question', () =>
		sitting(['That holds.'], async ({ engine, open, send }) => {
			const [card] = await open();
			const done = await send(card, 'Another tab won.');
			const stale = () => engine.submit(card.id, 'I check for zero.', undefined, undefined, undefined, card.question, undefined, undefined, undefined, card.last);
			await assert.rejects(stale, ConversationMovedError);
			const { submissions } = await engine.snapshot(card.id);
			assert.deepEqual(submissions.map((each) => each.text), ['Another tab won.']);
			assert.equal(done.last, submissions[0].id);
		}));

	it('an answer that begins like a key press is still the learner\'s words', () =>
		sitting(['That holds.'], async ({ open, send }) => {
			const [card] = await open();
			assert.deepEqual((await send(card, 'Questionnaire answers: n == 0.')).turns, [{ kind: 'answer', words: 'Questionnaire answers: n == 0.', reply: 'That holds.' }]);
		}));

	it('a question that comes back on a later card is marked with help when Socratink already wrote about it, also from before sign-in', () =>
		sitting(['A base case is the input the function answers without calling itself.', 'That holds.', 'That holds.', 'That holds.', 'That holds.'], async ({ engine, settle, open, read, send }) => {
			await send((await open())[0], 'I don’t know yet');
			const people = `registered,${learner}`;
			const signedIn = (await open(people)).at(-1);
			assert.equal(signedIn.question, countdown, 'the new account starts at the first question');
			await engine.submit(signedIn.id, 'It checks for zero.');
			await settle();
			assert.equal((await read(people)).at(-1).turns[0].withHelp, true, 'the explanation is one card away');
			let card;
			for (let tries = 0; tries < 3; tries += 1) {
				card = (await open()).at(-1);
				if (card.question === countdown) break;
				assert.equal((await send(card, 'My own try.')).turns[0].withHelp, undefined, 'a first try at a new question is their own');
			}
			assert.equal(card.question, countdown);
			assert.equal((await send(card, 'It checks for zero.')).turns[0].withHelp, true);
		}));

	it('cards belong to one learner, and follow a guest who signs in', () =>
		sitting(['That holds.'], async ({ open, read, send }) => {
			const [card] = await open();
			await send(card, 'It checks for zero.');
			assert.deepEqual(await read('someone-else'), []);
			assert.deepEqual((await read(`registered,${learner}`)).map((each) => each.id), [card.id]);
			assert.equal((await open(`registered,${learner}`)).length, 2);
		}));
});
