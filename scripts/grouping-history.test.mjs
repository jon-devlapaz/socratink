import assert from 'node:assert/strict';
import test from 'node:test';
import * as cards from '../src/questionnaire.ts';
import { visibleTurnsFromHistory } from '../src/ui/chat-turns.ts';
import { clue, durableFixture, inDirectory, retryQuestion } from './grouping-test-support.mjs';

test('restart keeps stack membership, exact words, source and separate Hint', { timeout: 35_000 }, async t => {
	const durable = await durableFixture(t, await inDirectory(t));
	const id = 'learner:grouping';
	const foreign = 'learner:other-grouping';
	let bridge = durable.bridge();
	const send = (fields, conversationId = id) => bridge.request('/' + conversationId, { method: 'POST',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'user', ...fields }) });
	async function admit(fields, conversationId = id) {
		const response = await send(fields, conversationId);
		assert.equal(response.status, 202, await response.clone().text());
		const { submissionId } = await response.json();
		const state = await durable.settled(conversationId, submissionId);
		return { submissionId, reply: state.messages.at(-1), card: cards.questionnaireFromReplyData(state.messages.at(-1).data) };
	}
	const initial = await admit({ body: 'Teach me payment retries.' });
	assert.equal(initial.card?.kind, 'grouping');
	const other = await admit({ body: 'Teach me payment retries.' }, foreign);
	const hintAction = { kind: 'hint', sourceId: initial.submissionId };
	const hinted = await admit({ body: cards.formatQuestionnaireAnswers(initial.card, [{ name: 'item', values: [], help: 'hint' }]),
		cardHelp: hintAction });
	assert.equal(hinted.reply.text, clue);
	assert.equal(hinted.card?.kind, 'grouping');
	const values = ['issued-a', 'issued-b'];
	const freeform = '  Same checkout.\nNo confirmation.  ';
	const sourceId = cards.groupingSourceId(id, hinted.submissionId);
	const answer = { sourceId, values, freeform };
	const body = cards.formatQuestionnaireAnswers(hinted.card, [{ name: 'item', values, freeform }]);
	assert.equal(body, 'Submitted stack: ["Initial $40 checkout","Identical retry after a missing confirmation"]\n  Reasoning: ' + freeform);
	const before = durable.requests.length;
	for (const rejected of [
		{ body },
		{ body: `  ${body}` },
		{ body: `Questionnaire answers:\n- ${hinted.card.items[0].prompt}: Initial $40 checkout` },
		{ body, cardAnswer: { ...answer, sourceId: cards.groupingSourceId(id, initial.submissionId) } },
		{ body, cardAnswer: { ...answer, sourceId: cards.groupingSourceId(foreign, other.submissionId) } },
		{ body, cardAnswer: { ...answer, sourceId: cards.groupingSourceId(foreign, hinted.submissionId) } },
		{ body, cardAnswer: { ...answer, values: [values[0], 'unissued'] } },
		{ body, cardAnswer: { ...answer, values: [values[0], values[0]] } },
		{ body, cardAnswer: { ...answer, values: [values[0]] } },
		{ body, cardAnswer: { ...answer, freeform: freeform.trim() } },
	]) assert.equal((await send(rejected)).status, 409, JSON.stringify(rejected));
	assert.equal(durable.requests.length, before);
	const submitted = await admit({ body, cardAnswer: answer });
	assert.equal(submitted.reply.text, retryQuestion);
	assert.equal(durable.requests.at(-1).findLast(message => message.role === 'user').content, body);
	assert.equal((await send({ body, cardAnswer: answer })).status, 409, 'the stack was already submitted');
	assert.equal((await send({ body })).status, 409, 'a raw stack is not evidence after moving on');
	const again = await admit({ body: 'Give me another payment retries card.' });
	const wordsAbsent = { sourceId: cards.groupingSourceId(id, again.submissionId), values };
	await admit({ body: cards.formatQuestionnaireAnswers(again.card, [{ name: 'item', values }]), cardAnswer: wordsAbsent });

	await durable.restart();
	bridge = durable.bridge();
	const history = await (await bridge.request('/' + id)).json();
	const evidence = history.messages.filter(message => message.role === 'user' && message.metadata?.cardAnswer);
	assert.deepEqual(evidence.map(message => message.metadata.cardAnswer), [answer, wordsAbsent]);
	assert.deepEqual(history.messages.flatMap(message => message.metadata?.cardHelp ?? []), [hintAction]);
	const turns = visibleTurnsFromHistory(history);
	assert.equal(turns.filter(turn => turn.reveal?.kind === 'hint' && turn.text === clue).length, 1);
	const placed = turns.filter(turn => turn.cardAnswer);
	assert.deepEqual(placed.map(turn => turn.shownText), [freeform, '']);
	assert.deepEqual(placed.map(turn => turn.grouping.filter(choice => turn.cardAnswer.values.includes(choice.value))
		.map(choice => choice.value).sort()), [values, values]);
	assert.equal(durable.requests.length, before + 3, 'only admitted turns reached the tutor, and restart did not call it');
});
