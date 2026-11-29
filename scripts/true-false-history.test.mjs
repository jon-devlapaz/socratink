import assert from 'node:assert/strict';
import test from 'node:test';
import { safeParse } from 'valibot';
import { PresentQuestionInputSchema, cardAnswerFits, questionnaireFromPresentQuestion, questionnaireFromReplyData } from '../src/questionnaire.ts';
import { executeLearningTool } from '../src/learning/tools.ts';
import { cardSubmission, visibleTurnsFromHistory } from '../src/ui/chat-turns.ts';
import { durableFixture, inDirectory } from './grouping-test-support.mjs';

const board = {
	prompt: 'Judge each claim about squares and rectangles.', trueFalse: true, reasoning: true,
	choices: [
		{ value: 'square', label: 'Every square is a rectangle.' },
		{ value: 'rectangle', label: 'Every rectangle is a square.' },
	],
};

test('a True/False tool accepts two to six claims and requires an explicit judgment for every claim', () => {
	assert.ok(safeParse(PresentQuestionInputSchema, board).success);
	for (const input of [{ ...board, grouping: true }, { ...board, choices: ['1'] }, { ...board, choices: Array(7).fill('claim') }]) {
		assert.equal(safeParse(PresentQuestionInputSchema, input).success, false);
	}
	const choices = board.choices.map(choice => choice.value);
	const answer = { sourceId: 'source', values: choices, falseValues: [] };
	const card = questionnaireFromPresentQuestion(board);
	assert.ok(cardAnswerFits(card, answer));
	assert.ok(cardAnswerFits(card, { ...answer, values: [], falseValues: choices }));
	assert.equal(cardAnswerFits(questionnaireFromPresentQuestion({ ...board, trueFalse: false }), answer), false);
});

test('only True/False refuses repeated claim text even when the IDs differ', () => {
	const choices = [
		{ label: 'A square has four sides.', value: 'first' },
		{ label: ' A square has  four sides. ', value: 'second' },
		'A square has four corners.',
	];
	const issue = mode => executeLearningTool('present_question', { prompt: board.prompt, choices, ...mode }, 'duplicates');
	assert.throws(() => issue({ trueFalse: true }), /different text/);
	for (const mode of [{}, { grouping: true }]) {
		const card = issue(mode).data.questionnaire[0];
		assert.equal(card.items[0].choices.length, choices.length);
	}
});

test('a local tutor receives the submitted sides and History restores them after a restart', { timeout: 35_000 }, async t => {
	const next = 'Does a two-by-five rectangle fit your judgment?';
	const durable = await durableFixture(t, await inDirectory(t), {
		card: board, respond: text => text.includes('"False":["Every rectangle is a square."]') ? next : 'Which example can test the other claim?',
	});
	const conversationId = 'learner:judgments';
	let bridge = durable.bridge();
	const send = fields => bridge.request('/' + conversationId, { method: 'POST',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'user', ...fields }) });
	async function accept(fields) {
		const result = await send(fields);
		assert.equal(result.status, 202, await result.clone().text());
		const { submissionId } = await result.json();
		return (await durable.settled(conversationId, submissionId)).messages.at(-1);
	}
	const initial = await accept({ body: 'Let me sort some geometry claims.' });
	const initialCard = questionnaireFromReplyData(initial.data);
	assert.equal(initialCard.kind, 'true-false');
	const hint = cardSubmission({ role: 'Assistant', questionnaire: initialCard, submissionId: initial.submissionId },
		[{ name: 'item', values: [], help: 'hint' }], conversationId);
	const hinted = await accept(hint);
	const card = questionnaireFromReplyData(hinted.data);
	assert.equal(card.kind, 'true-false');
	const source = { role: 'Assistant', questionnaire: card, submissionId: hinted.submissionId };
	const choices = { name: 'item', values: ['square'], falseValues: ['rectangle'], freeform: '  Look at opposite sides.\n  ' };
	const submitted = cardSubmission(source, [choices], conversationId);
	const body = 'Submitted judgments: {"True":["Every square is a rectangle."],"False":["Every rectangle is a square."]}\n  Reasoning: ' + choices.freeform;
	assert.equal(submitted.body, body);
	const before = durable.requests.length;
	for (const fields of [
		{ body },
		{ body: '  ' + body },
		cardSubmission(source, [{ ...choices, falseValues: undefined }], conversationId),
		cardSubmission(source, [{ ...choices, falseValues: [] }], conversationId),
		cardSubmission(source, [{ ...choices, falseValues: ['square'] }], conversationId),
		cardSubmission(source, [{ ...choices, falseValues: ['unknown'] }], conversationId),
		cardSubmission(source, [{ ...choices, values: ['square', 'square'] }], conversationId),
		cardSubmission(source, [choices], 'another-conversation'),
		cardSubmission({ ...source, submissionId: initial.submissionId }, [choices], conversationId),
		{ ...submitted, body: body.replace('"False"', '"True"') },
	]) assert.equal((await send(fields)).status, 409, JSON.stringify(fields));
	assert.equal(durable.requests.length, before);
	assert.equal((await accept(submitted)).text, next);
	assert.equal(durable.requests.at(-1).findLast(message => message.role === 'user').content, body);
	assert.equal((await send(submitted)).status, 409, 'already submitted');
	const second = await accept({ body: 'Try another board.' });
	const allTrue = cardSubmission({ role: 'Assistant', questionnaire: questionnaireFromReplyData(second.data), submissionId: second.submissionId },
		[{ name: 'item', values: ['rectangle', 'square'], falseValues: [] }], conversationId);
	assert.equal((await accept(allTrue)).text, 'Which example can test the other claim?');
	await durable.restart();
	bridge = durable.bridge();
	const history = await (await bridge.request('/' + conversationId)).json();
	const turns = visibleTurnsFromHistory(history);
	const placed = turns.filter(turn => turn.trueFalse);
	assert.deepEqual(placed.map(turn => turn.cardAnswer), [submitted.cardAnswer, allTrue.cardAnswer]);
	assert.deepEqual(placed.map(turn => turn.shownText), [choices.freeform, '']);
	assert.deepEqual(placed[0].trueFalse, card.items[0].choices);
	assert.deepEqual(turns.flatMap(turn => turn.cardHelp ?? []), [hint.cardHelp]);
});
