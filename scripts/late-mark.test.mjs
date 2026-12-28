import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { formatQuestionnaireAnswers, questionnaireFromParts } from '../src/questionnaire.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, finishTool, fixture, until } from './durable-engine-fixture.mjs';

// Failure case (Astra's read of PR 728, 2026-12-27): the tutor wrote the answer and marked it last, so the learner read it, saw it turn
// into a See it card, pressed Try once more and copied it. The copy was stored as the learner's own work.
const { map } = curatedAtHome(curatedHomeId('learner-late', 'recursion'));
const answer = 'A base case returns without calling itself.';
const card = (reply) => questionnaireFromParts(reply.parts);

/** Plays a chat of `rounds` from the tutor, up to its card. Then the learner goes on as `then` says and gives the answer.
 * Each round is [words, mark]: the words come first, then the mark. Returns whether that answer was stored as seen-help. */
const seenHelp = (learner, rounds, then = 'try', filler = '') => {
	let found;
	return fixture(async ({ requests, responses, options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const id = 'learner-late:chat';
		const engine = await openEngine({ ...options, skillMap: store, keepAlive: () => {} });
		const turns = () => requests.flatMap((messages, index) => messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]);
		let count = 0;
		const tutor = async () => { count += 1; return responses[(await until(async () => turns(), (all) => all.length >= count))[count - 1]]; };
		const settled = (index) => until(() => engine.snapshot(id), (state) => state.submissions[index]?.outcome);
		try {
			await store.saveMap(id, map);
			await engine.submit(id, learner);
			for (const [words, mark] of rounds) {
				const stream = await tutor();
				if (!mark) { finish(stream, words); continue; }
				if (words) chunk(stream, { content: words });
				finishTool(stream, 'mark_reveal', { kind: mark }, `mark-${count}`);
			}
			const shown = project(id, await settled(0));
			assert.doesNotMatch(JSON.stringify(shown), /readBeforeCard/, 'credit alone reads it');
			assert.ok(card(shown.messages.at(-1)), 'the answer went behind the card');
			let last = 0;
			if (then === 'try') {
				const choice = card(shown.messages.at(-1));
				await engine.submit(id, formatQuestionnaireAnswers(choice, [{ name: choice.items[0].name, values: ['try-once-more'] }]));
				finish(await tutor(), 'What stops a recursion?');
				await settled(1);
				last = 1;
			}
			if (filler) {
				await engine.submit(id, filler);
				finish(await tutor(), 'What stops a recursion?');
				await settled(last += 1);
			}
			await engine.submit(id, answer);
			finish(await tutor(), 'Yes, that holds.');
			const snapshot = await settled(last + 1);
			const why = {};
			assert.deepEqual(await judgeSubmission({ store, conversationId: id, snapshot, submissionId: snapshot.submissions[last + 1].id, why: (facts) => Object.assign(why, facts),
				complete: async () => JSON.stringify({ roomId: map.rooms[0].id, kind: 'recall', unprompted: true, aided: false, result: 'correct' }) }), { grade: 'recorded' });
			found = (await store.checks(id, ['learner-late'])).at(-1).seenHelp ?? false;
			assert.equal(why['socratink.help.read_before_card'] ?? false, found, 'the trace says why');
		} finally { await engine.close(); await store.close(); }
	}).then(() => found);
};

test('an answer that showed before its card counts as help for the answer after it', async () => {
	assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], ['', undefined]]), true, 'marked last');
	assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], ['What would you try next?', undefined]]), true, 'then only a question');
	assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'worked_example'], ['', undefined]], 'type'), true, 'typed under the card');
	assert.equal(await seenHelp('Give me a hint.', [['', 'hint'], [answer, 'full_answer'], ['', undefined]]), true, 'a hint marked first');
	// The fresh review of PR 731: a line that the page hides after the mark took the help away again.
	for (const after of ['Reveal recorded.', '(Full answer marked)', 'Reveal recorded.\n\nWhat stops a recursion?', 'Your turn. What stops a recursion?', 'Now you try it.']) {
		assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], [after, undefined]]), true, after);
	}
	assert.equal(await seenHelp('It checks if n is 0.', [['`if n == 0: return`', 'full_answer'], ['', undefined]]), true, 'an answer that is only code');
	assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], ['', undefined]], 'try', 'ok'), true, 'past an "ok"');
	// The second read: words after the mark can't tell feedback from an answer, so any words that showed before it count as help.
	for (const after of ['What does `arr.length` return?', 'What does this return?\n\n```js\narr.length\n```', 'What is 3.5 times 2?', "Now it's your turn. What stops a recursion?", 'That is the whole idea.', answer]) {
		assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], [after, undefined]]), true, after);
	}
	assert.equal(await seenHelp('It checks if n is 0.', [['You saw the check.', 'full_answer'], [answer, undefined]]), true, 'feedback, the mark, then the answer');
});

test('any words before a late mark count as help, because the record cannot tell what the page showed of them', async () => {
	// Astra's reads of PR 732: the page shows the clue as it arrives. Then it takes the sentence back, or freezes with the clue on screen.
	for (const words of ['Stop at zero or the calls never end — without giving the answer away.', 'Stop at zero or the calls never end. The answer is zero.',
		'Stop at zero or the calls never end, okay?', '[]', 'Stop at zero or the calls never end. <think>I should mark this.</think>']) {
		assert.equal(await seenHelp('It checks if n is 0.', [[words, 'full_answer'], ['', undefined]]), true, words);
	}
	// The price: words that gave nothing away count too.
	for (const words of ['What do we know?', 'Reveal recorded.']) {
		assert.equal(await seenHelp('It checks if n is 0.', [[words, 'full_answer'], [answer, undefined]]), true, words);
	}
});

test('an answer the learner never read is no help', async () => {
	assert.equal(await seenHelp('It checks if n is 0.', [['', 'full_answer'], [answer, undefined]]), false, 'marked first');
	assert.equal(await seenHelp('Show me the answer because my exam is today.', [[answer, 'full_answer'], ['', undefined]]), false, 'held back by the page');
	assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], ['', undefined]], 'try', 'next question'), false, 'another question since');
});

test('in a room, the next written question counts as help too, because it can give away the answer to the one before', async () => {
	const home = curatedHomeId('learner-late', 'ai-agents');
	const curated = curatedAtHome(home);
	const room = curated.map.rooms.find(({ id }) => curated.checks.get(id)?.[1]?.prompt.includes('two kinds of stop'));
	const next = curated.checks.get(room.id)[1].prompt;
	/** Sends `words` one at a time, then the mark. */
	const readBeforeCard = async (words) => {
		let found;
		await fixture(async ({ requests, responses, options }) => {
			const store = createSqliteSkillMapStore(':memory:');
			const id = 'learner-late:room';
			const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
			const tutorAt = async (count) => responses[(await until(async () => requests.flatMap((messages, index) =>
				messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (all) => all.length >= count))[count - 1]];
			try {
				await store.saveMap(home, curated.map);
				await store.linkMap(id, home, room.id);
				await engine.submit(id, 'It acts, reads the result, and never stops.');
				const first = await tutorAt(1);
				for (const word of words.match(/\s*\S+/gu)) chunk(first, { content: word });
				finishTool(first, 'mark_reveal', { kind: 'full_answer' });
				finish(await tutorAt(2), '');
				const { submissions, messages } = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome);
				assert.equal(messages.at(-1).data?.questionnaire?.length, 1, 'the reply went behind the See it card');
				found = submissions[0].readBeforeCard ?? false;
			} finally {
				for (const response of responses) if (!response.writableEnded) response.end();
				await engine.close(); await store.close();
			}
		});
		return found;
	};
	assert.equal(await readBeforeCard(next), true, 'the next question alone');
	assert.equal(await readBeforeCard(`It stops when the job is done.\n\n${next}`), true, 'words above it');
});

test('a typed topic\'s opening is code\'s own words, so what the tutor wrote and marked there was never read', () => fixture(async ({ requests, responses, options }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const id = 'learner-late:typed';
	const correct = JSON.stringify({ roomId: map.rooms[0].id, kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, keepAlive: () => {} });
	const reply = async (count) => responses[(await until(async () => requests, (all) => all.length >= count)).length - 1];
	const settled = (index) => until(() => engine.snapshot(id), (state) => state.submissions[index]?.outcome);
	try {
		await engine.submit(id, 'I want to learn recursion.');
		const opening = await reply(1);
		chunk(opening, { content: answer });
		finishTool(opening, 'mark_reveal', { kind: 'full_answer' }, 'mark-1');
		finish(await reply(2), '');
		const shown = project(id, await settled(0)).messages.at(-1);
		assert.equal(card(shown), undefined);
		assert.doesNotMatch(JSON.stringify(shown), /base case/, 'the page never showed it');
		await engine.submit(id, 'It must check whether n is zero first, or the calls never end.');
		finish(await reply(3), 'Yes, that holds.');
		const snapshot = await settled(1);
		await judgeSubmission({ store, conversationId: id, snapshot, submissionId: snapshot.submissions[1].id, complete: async () => correct });
		assert.equal((await store.checks(id, ['learner-late'])).at(-1).seenHelp, false);
	} finally { await engine.close(); await store.close(); }
}));
