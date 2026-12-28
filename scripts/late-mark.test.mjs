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
const seenHelp = (learner, rounds, then = 'try', ok = false) => {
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
			if (ok) {
				await engine.submit(id, 'ok');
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
	assert.equal(await seenHelp('It checks if n is 0.', [[answer, 'full_answer'], ['', undefined]], 'try', true), true, 'past an "ok"');
});

test('an answer the learner never read is no help', async () => {
	assert.equal(await seenHelp('It checks if n is 0.', [['', 'full_answer'], [answer, undefined]]), false, 'marked first');
	assert.equal(await seenHelp('It checks if n is 0.', [['You saw the check.', 'full_answer'], [answer, undefined]]), false, 'feedback, the mark, then the answer');
	assert.equal(await seenHelp('It checks if n is 0.', [['What do we know?', 'full_answer'], [answer, undefined]]), false, 'a question first');
	assert.equal(await seenHelp('Show me the answer because my exam is today.', [[answer, 'full_answer'], ['', undefined]]), false, 'held back by the page');
	assert.equal(await seenHelp('It checks if n is 0.', [['Good, you saw the check.', 'full_answer'], ['```python\nif n == 0:\n    return\n```', undefined]]), false, 'feedback, the mark, then an answer that is only code');
	assert.equal(await seenHelp('It checks if n is 0.', [['You saw the check.', 'full_answer'], ['Zero.', undefined]]), false, 'feedback, the mark, then a one-word answer');
});
