import assert from 'node:assert/strict';
import test from 'node:test';
import {
	displayedAssistantTurn,
	displayedLearnerTurn,
	foldedHint,
	groupEarlierSteps,
	hintRequestText,
	isHelpAction,
	offersHint,
	questionsWithDrafts,
	roomEnded,
	keepsQuestionDraft,
	splitCurrentTurns,
	visibleTurnsFromHistory,
} from '../src/ui/chat-turns.ts';
import { explainQuestion, learnerVisibleText } from '../src/learning/learner-text.ts';
import { withWrittenEnding } from '../src/learning/step.ts';
import { formatSteeringMessage } from '../src/ui/steering.ts';
import { formatQuestionnaireAnswers, questionnaireFromPresentQuestion } from '../src/questionnaire.ts';

const questionnaire = {
	kind: 'question',
	submitLabel: 'Continue',
	items: [
		{
			name: 'path',
			prompt: 'How should we begin?',
			required: true,
			multiple: false,
			choices: [{ value: 'example', label: 'Worked example' }],
		},
	],
};

test('projects only visible learner and assistant turns from conversation history', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{
				display: 'visible',
				role: 'user',
				parts: [
					{ type: 'text', text: 'First' },
					{ type: 'text', text: 'Second' },
				],
			},
			{
				display: 'visible',
				role: 'assistant',
				parts: [
					{ type: 'text', text: '' },
					{ type: 'data-questionnaire', data: questionnaire },
				],
			},
			{
				display: 'visible',
				role: 'assistant',
				parts: [{ type: 'reasoning', text: 'not learner-facing' }],
			},
		],
	});

	assert.deepEqual(turns, [
		{ role: 'You', text: 'First\n\nSecond' },
		{ role: 'Assistant', text: '', questionnaire },
	]);
});

test('projects assistant tool calls from dynamic-tool parts', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{
				display: 'visible',
				role: 'assistant',
				parts: [
					{
						type: 'dynamic-tool',
						toolName: 'present_question',
						toolCallId: 'call_q',
						state: 'output-available',
						input: {},
						output: 'Question presented on the card.',
					},
					{ type: 'data-questionnaire', data: questionnaire },
				],
			},
		],
	});

	assert.deepEqual(turns, [
		{
			role: 'Assistant',
			text: '',
			questionnaire,
		},
	]);
});

test('keeps mark_reveal off the card and skips a reveal-only empty turn', () => {
	const reveal = { kind: 'worked_example', target: 'Recover an admitted request' };
	assert.deepEqual(
		visibleTurnsFromHistory({
			settlements: [],
			messages: [
				{
					display: 'visible',
					role: 'assistant',
					parts: [
						{ type: 'text', text: 'A stable submission identifier is evidence.' },
						{
							type: 'dynamic-tool',
							toolName: 'mark_reveal',
							toolCallId: 'call_reveal',
							state: 'output-available',
							input: reveal,
							output: 'Reveal recorded.',
						},
						{ type: 'data-reveal', data: reveal },
					],
				},
				{
					display: 'visible',
					role: 'assistant',
					parts: [
						{
							type: 'dynamic-tool',
							toolName: 'mark_reveal',
							toolCallId: 'call_quiet',
							state: 'output-available',
							input: { kind: 'hint' },
							output: 'Reveal recorded.',
						},
						{ type: 'data-reveal', data: { kind: 'hint' } },
					],
				},
			],
		}),
		[{ role: 'Assistant', text: 'A stable submission identifier is evidence.', reveal }],
	);
});

// Failure cases: the protocol header or the tutor's instruction shows as the
// learner's words; the answered question repeats inside the learner turn; the
// sent text changes, which breaks retry matching.
test('shows card answers and steering in the learner\'s own words', () => {
	const answer = 'Questionnaire answers:\n- How should we begin?: Worked example, I learn from cases';
	assert.deepEqual(displayedLearnerTurn(answer, questionnaire), {
		role: 'You',
		text: answer,
		learnerKind: 'questionnaire-reply',
		shownText: 'Worked example, I learn from cases',
	});
	assert.equal(displayedLearnerTurn('Questionnaire answers:\n- Path: Worked example').shownText, 'Path: Worked example');
	assert.equal(displayedLearnerTurn(formatSteeringMessage('smaller-step')).shownText, 'Smaller step, please.');
	assert.equal(displayedLearnerTurn(formatSteeringMessage('try-unaided')).shownText, 'Let me try this unaided.');
	assert.equal(displayedLearnerTurn(formatSteeringMessage('smaller-step')).text, formatSteeringMessage('smaller-step'));
	assert.equal(displayedLearnerTurn('Steering: an older wording').shownText, 'an older wording');
	assert.deepEqual(displayedLearnerTurn('My own words'), { role: 'You', text: 'My own words' });
});

test('only explicit Hint and Try on my own keep a draft attached to the same question', () => {
	const reply = (submissionId, question = questionnaire) => displayedAssistantTurn({ text: '', submissionId, questionnaire: question });
	const previous = reply('original');
	const same = reply('returned');
	const unaided = displayedLearnerTurn(formatSteeringMessage('try-unaided'));
	const hint = sourceId => displayedLearnerTurn('Help', questionnaire, { kind: 'hint', sourceId });
	const smaller = displayedLearnerTurn(formatSteeringMessage('smaller-step'));
	const textReply = displayedAssistantTurn({ text: 'What would you check first?' });
	assert.deepEqual(questionsWithDrafts([previous, hint('original'), same, unaided, reply('again')]),
		{ current: 'original', earlier: new Set() });
	const missingClue = reply('no-clue', { ...questionnaire, items: [{ ...questionnaire.items[0], description: 'Try Hint again.' }] });
	assert.deepEqual(questionsWithDrafts([previous, hint('original'), missingClue, unaided, same]),
		{ current: 'original', earlier: new Set() });
	for (const action of [smaller, displayedLearnerTurn('My answer'), hint('unrelated')]) {
		assert.deepEqual(questionsWithDrafts([previous, action, same]), { current: 'returned', earlier: new Set() });
	}
	assert.deepEqual(questionsWithDrafts([previous, unaided, textReply]), { current: undefined, earlier: new Set(['original']) });
	assert.deepEqual(questionsWithDrafts([previous, smaller, textReply]), { current: undefined, earlier: new Set() });
});

// #268: I don't know dropped the unsent pick and reasoning even when the same card came back.
test('I don\'t know keeps the draft only when the same card comes back', () => {
	const reply = (submissionId, question = questionnaire) => displayedAssistantTurn({ text: '', submissionId, questionnaire: question });
	const unknown = displayedLearnerTurn('Help', questionnaire, { kind: 'unknown', sourceId: 'original' });
	assert.equal(keepsQuestionDraft(unknown), true);
	const restored = reply('restored', { ...questionnaire, items: [{ ...questionnaire.items[0], description: 'Try Hint again.' }] });
	assert.deepEqual(questionsWithDrafts([reply('original'), unknown, restored]), { current: 'original', earlier: new Set() });
	const consentCard = { ...questionnaire, kind: 'reveal-consent' };
	const consent = reply('consent', consentCard);
	assert.deepEqual(questionsWithDrafts([reply('original'), unknown, consent]), { current: 'original', earlier: new Set() });
	// Try once more brings the card back with its draft; See it leaves the card behind (#268).
	const tryAgain = displayedLearnerTurn('Questionnaire answers:\n- I can show a full answer.: Try once more', consentCard);
	assert.equal(keepsQuestionDraft(tryAgain, consentCard), true);
	assert.deepEqual(questionsWithDrafts([reply('original'), unknown, consent, tryAgain, reply('again')]),
		{ current: 'original', earlier: new Set() });
	const answer = displayedAssistantTurn({ text: 'The full answer.', submissionId: 'answer' });
	assert.deepEqual(questionsWithDrafts([reply('original'), unknown, consent, tryAgain, answer]),
		{ current: undefined, earlier: new Set() });
	const other = reply('other', { ...questionnaire, items: [{ ...questionnaire.items[0], prompt: 'Which one is lighter?' }] });
	assert.deepEqual(questionsWithDrafts([reply('original'), unknown, other]), { current: 'other', earlier: new Set() });
});

test('history pairs a card answer with the card it answers', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{ role: 'assistant', display: 'visible', parts: [{ type: 'data-questionnaire', data: questionnaire }] },
			{ role: 'user', display: 'visible', parts: [{ type: 'text', text: 'Questionnaire answers:\n- How should we begin?: Asked for a hint.' }] },
		],
	});
	assert.equal(turns.at(-1).shownText, 'Asked for a hint.');
});

// Failure case (#241): the YOU line joins the chosen answer and the reasoning
// with ", " into one run-on sentence; or the fix drops either part from the
// saved turn the tutor receives.
test('a card answer shows the choice and the reasoning as two labelled parts', () => {
	const card = questionnaireFromPresentQuestion({
		prompt: 'Why do seasons change?',
		choices: ['Earth\'s rotational axis is tilted relative to its orbital plane, changing sunlight angle and day length', 'Earth moves closer to the Sun'],
		reasoning: true,
	});
	const [tilt, distance] = card.items[0].choices;
	const reasoning = 'The tilt changes the angle of sunlight and day length through the year, so seasons change.';
	const text = formatQuestionnaireAnswers(card, [{ name: 'item', values: [tilt.value], freeform: reasoning }]);
	assert.equal(text, `Questionnaire answers:\n- Why do seasons change?: ${tilt.label}\n  Reasoning: ${reasoning}`,
		'the tutor receives the choice and the reasoning on separate lines (#259)');
	const shown = `Your choice: ${tilt.label}\nYour reasoning: ${reasoning}`;
	assert.deepEqual(displayedLearnerTurn(text, card), { role: 'You', text, learnerKind: 'questionnaire-reply', shownText: shown });
	const saved = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{ role: 'assistant', parts: [{ type: 'data-questionnaire', data: card }] },
			{ role: 'user', parts: [{ type: 'text', text }] },
		],
	});
	assert.equal(saved.at(-1).shownText, shown, 'a reload shows the same two parts');
	assert.equal(saved.at(-1).text, text);
	const choiceOnly = formatQuestionnaireAnswers(card, [{ name: 'item', values: [distance.value] }]);
	assert.equal(displayedLearnerTurn(choiceOnly, card).shownText, distance.label);
	const reasoningOnly = formatQuestionnaireAnswers(card, [{ name: 'item', values: [], freeform: reasoning }]);
	assert.equal(displayedLearnerTurn(reasoningOnly, card).shownText, reasoning);
	const multiple = { ...card, items: [{ ...card.items[0], multiple: true }] };
	const both = formatQuestionnaireAnswers(multiple, [{ name: 'item', values: [distance.value, tilt.value] }]);
	assert.equal(displayedLearnerTurn(both, multiple).shownText, `${distance.label}, ${tilt.label}`);
	const bothWithReason = formatQuestionnaireAnswers(multiple, [{ name: 'item', values: [distance.value, tilt.value], freeform: reasoning }]);
	assert.equal(displayedLearnerTurn(bothWithReason, multiple).shownText,
		`Your choices: ${distance.label}, ${tilt.label}\nYour reasoning: ${reasoning}`);
});

// Failure case (#259): an older multiple-choice answer joined the labels and
// the reasoning with ", ", so reasoning that starts with another choice's label
// cannot be told from a second choice. History shows the old answer intact.
test('an older multiple-choice answer whose reasoning starts with a label shows intact', () => {
	const single = questionnaireFromPresentQuestion({
		prompt: 'Which of these change the seasons?',
		choices: ['The tilt of the axis, as the year goes on', 'The distance to the sun'],
		reasoning: true,
	});
	const card = { ...single, items: [{ ...single.items[0], multiple: true }] };
	const [tilt, distance] = card.items[0].choices;
	const answer = `${tilt.label}, ${distance.label}, is what I thought at first.\nNow I doubt it.`;
	const text = `Questionnaire answers:\n- ${card.items[0].prompt}: ${answer}`;
	assert.equal(displayedLearnerTurn(text, card).shownText, answer, 'no choice is guessed from old text');
	const saved = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{ role: 'assistant', parts: [{ type: 'data-questionnaire', data: card }] },
			{ role: 'user', parts: [{ type: 'text', text }] },
		],
	});
	assert.equal(saved.at(-1).shownText, answer, 'a reload shows the whole old answer');
	assert.equal(saved.at(-1).text, text);
	const sentWithoutFields = `Questionnaire answers:\n- ${card.items[0].prompt}: ${tilt.label}, ${distance.label}\n  Reasoning: It varies.`;
	assert.equal(displayedLearnerTurn(sentWithoutFields, card).shownText,
		`Your choices: ${tilt.label}, ${distance.label}\nYour reasoning: It varies.`, 'a label with a comma stays one choice');
});

// Failure case (#259): on a single-choice card, reasoning that starts with
// another choice's label and ", " shows as a second choice, and those words
// drop out of the reasoning line. Older lessons saved this joined text only.
test('an older single-choice answer shows one choice and the reasoning as typed', () => {
	const card = questionnaireFromPresentQuestion({
		prompt: 'What happens to the block in water?',
		choices: ['It floats on the surface of the water', 'It sinks to the bottom of the tank'],
		reasoning: true,
	});
	const [floats, sinks] = card.items[0].choices;
	const reasoning = `${sinks.label}, that's what I'd expect for most solids.\nBut this one is wood.`;
	const text = `Questionnaire answers:\n- ${card.items[0].prompt}: ${floats.label}, ${reasoning}`;
	const shown = `Your choice: ${floats.label}\nYour reasoning: ${reasoning}`;
	assert.equal(displayedLearnerTurn(text, card).shownText, shown);
	const saved = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{ role: 'assistant', parts: [{ type: 'data-questionnaire', data: card }] },
			{ role: 'user', parts: [{ type: 'text', text }] },
		],
	});
	assert.equal(saved.at(-1).shownText, shown, 'a reload shows the same single choice');
	assert.equal(saved.at(-1).text, text, 'the sent text is unchanged');
});

// Failure case (#259): History rebuilds the answer from the joined text, so
// words from another choice, commas, and line breaks change what it shows.
test('a saved card answer shows its submitted fields with the question it answers', () => {
	const card = questionnaireFromPresentQuestion({
		prompt: 'What happens to the block in water?',
		choices: ['It floats on the surface of the water', 'It sinks to the bottom of the tank'],
		reasoning: true,
	});
	const [floats, sinks] = card.items[0].choices;
	const reasoning = `${sinks.label}, that's what I'd expect, for most solids.\nBut this one is wood.`;
	const cardAnswer = { sourceId: '7', values: [floats.value], freeform: reasoning };
	const text = formatQuestionnaireAnswers(card, [{ name: 'item', values: cardAnswer.values, freeform: reasoning }]);
	const choiceOnly = { sourceId: '9', values: [sinks.value] };
	const saved = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{ role: 'assistant', submissionId: '7', parts: [{ type: 'data-questionnaire', data: card }] },
			{ role: 'user', submissionId: '8', metadata: { cardAnswer }, parts: [{ type: 'text', text }] },
			{ role: 'assistant', submissionId: '8', parts: [{ type: 'data-questionnaire', data: card }] },
			{ role: 'user', submissionId: '9', metadata: { cardAnswer: choiceOnly },
				parts: [{ type: 'text', text: formatQuestionnaireAnswers(card, [{ name: 'item', values: choiceOnly.values }]) }] },
		],
	});
	assert.equal(saved[1].shownText, `Your choice: ${floats.label}\nYour reasoning: ${reasoning}`);
	assert.deepEqual(saved[1].cardAnswer, cardAnswer);
	assert.equal(saved[3].shownText, sinks.label);
	assert.equal(saved[2].questionnaire.items[0].prompt, card.items[0].prompt, 'each answer sits under the question it answers');
	assert.equal(displayedLearnerTurn(text, card).shownText, `Your choice: ${floats.label}\nYour reasoning: ${reasoning}`,
		'the sent text alone shows the same two parts');
});

test('dedupes only an adjacent failed or aborted learner retry with the same text', () => {
	const user = (id, text) => ({
		id,
		submissionId: id,
		display: 'visible',
		role: 'user',
		parts: [{ type: 'text', text }],
	});
	const turns = visibleTurnsFromHistory({
		settlements: [
			{ submissionId: 'aborted', outcome: 'aborted' },
		],
		messages: [
			user('aborted', 'same learner work'),
			user('retry', 'same learner work'),
		],
	});

	assert.deepEqual(turns, [{ role: 'You', text: 'same learner work' }]);
});

test('dedupes a contiguous aborted submission group with a partial assistant before its retry', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [{ submissionId: 'aborted', outcome: 'aborted' }],
		messages: [
			{
				id: 'aborted-user',
				submissionId: 'aborted',
				display: 'visible',
				role: 'user',
				parts: [{ type: 'text', text: 'same learner work' }],
			},
			{
				id: 'aborted-partial',
				submissionId: 'aborted',
				display: 'visible',
				role: 'assistant',
				parts: [{ type: 'text', text: 'partial reply' }],
			},
			{
				id: 'retry-user',
				submissionId: 'retry',
				display: 'visible',
				role: 'user',
				parts: [{ type: 'text', text: 'same learner work' }],
			},
			{
				id: 'retry-assistant',
				submissionId: 'retry',
				display: 'visible',
				role: 'assistant',
				parts: [{ type: 'text', text: 'complete reply' }],
			},
		],
	});

	assert.deepEqual(turns, [
		{ role: 'You', text: 'same learner work' },
		{ role: 'Assistant', text: 'complete reply', submissionId: 'retry' },
	]);
});

test('preserves a non-adjacent failed same-text attempt across another exchange', () => {
	const user = (id, text) => ({
		id,
		submissionId: id,
		display: 'visible',
		role: 'user',
		parts: [{ type: 'text', text }],
	});
	const assistant = {
		id: 'assistant',
		submissionId: 'unrelated',
		display: 'visible',
		role: 'assistant',
		parts: [{ type: 'text', text: 'unrelated reply' }],
	};
	const turns = visibleTurnsFromHistory({
		settlements: [{ submissionId: 'failed-old', outcome: 'failed' }],
		messages: [
			user('failed-old', 'same learner work'),
			user('unrelated', 'different learner work'),
			assistant,
			user('later-repeat', 'same learner work'),
		],
	});

	assert.deepEqual(turns, [
		{ role: 'You', text: 'same learner work', stopped: 'failed' },
		{ role: 'You', text: 'different learner work' },
		{ role: 'Assistant', text: 'unrelated reply', submissionId: 'unrelated' },
		{ role: 'You', text: 'same learner work' },
	]);
});

// A learner who came back could take half an explanation for the whole one, and a question whose card never came said
// "present_question · running" (#303).
test('a stopped or failed reply says so, and a call it left unfinished is gone', () => {
	const say = (submissionId, role, ...parts) => ({ submissionId, role, display: 'visible', parts });
	const words = (text) => ({ type: 'text', text });
	const running = { type: 'dynamic-tool', toolName: 'present_question', toolCallId: 'call', state: 'input-available', input: {} };
	const turns = visibleTurnsFromHistory({
		settlements: [
			{ submissionId: 'whole', outcome: 'completed' }, { submissionId: 'half', outcome: 'aborted' },
			{ submissionId: 'card', outcome: 'failed' }, { submissionId: 'later', outcome: 'completed' },
		],
		messages: [
			say('whole', 'user', words('What is a loop?')), say('whole', 'assistant', words('It repeats.')),
			say('half', 'user', words('What is recursion?')), say('half', 'assistant', words('Start by picturing a ball.'), running),
			say('card', 'user', words('Ask me something')), say('card', 'assistant', running),
			say('later', 'user', words('And a base case?')), say('later', 'assistant', words('It stops the calls.')),
		],
	});
	assert.deepEqual(turns, [
		{ role: 'You', text: 'What is a loop?' }, { role: 'Assistant', text: 'It repeats.', submissionId: 'whole' },
		{ role: 'You', text: 'What is recursion?' }, { role: 'Assistant', text: 'Start by picturing a ball.', submissionId: 'half', stopped: 'aborted' },
		{ role: 'You', text: 'Ask me something', stopped: 'failed' },
		{ role: 'You', text: 'And a base case?' }, { role: 'Assistant', text: 'It stops the calls.', submissionId: 'later' },
	]);
});

test('splits the latest learner and closing reply into the current beat', () => {
	const turns = [
		{ role: 'Assistant', text: 'Earlier opening reply' },
		{ role: 'You', text: 'Earlier learner turn' },
		{ role: 'Assistant', text: 'Earlier reply' },
		{ role: 'You', text: 'Current learner turn' },
		{ role: 'Assistant', text: 'Current reply' },
	];

	assert.deepEqual(splitCurrentTurns(turns), {
		earlier: turns.slice(0, 3),
		current: turns.slice(3),
	});
	assert.deepEqual(splitCurrentTurns(turns.slice(0, 2)), {
		earlier: [],
		current: turns.slice(0, 2),
	});
});

test('a hint keeps the open question in the current beat', () => {
	const turns = [
		{ role: 'You', text: 'Earlier learner turn' },
		{ role: 'Assistant', text: 'Out of 1,000 students, 3% have an allergy. What share of all students is flagged?' },
		{ role: 'You', text: 'Can I get a hint?' },
		{ role: 'Assistant', text: 'Hint: look for a number that is not about flagged students only.' },
	];
	assert.deepEqual(splitCurrentTurns(turns), { earlier: turns.slice(0, 1), current: turns.slice(1) });
	const again = [...turns, { role: 'You', text: 'Can I get a hint?' }, { role: 'Assistant', text: 'Second hint.' }];
	assert.deepEqual(splitCurrentTurns(again), { earlier: again.slice(0, 1), current: again.slice(1) });
	const answered = [...turns, { role: 'You', text: '3%' }, { role: 'Assistant', text: 'Right. Next question?' }];
	assert.deepEqual(splitCurrentTurns(answered), { earlier: answered.slice(0, 4), current: answered.slice(4) });
});

test('groups earlier turns into learner-started steps', () => {
	const opening = { role: 'Assistant', text: 'Welcome' };
	const asked = { role: 'You', text: 'Earlier learner turn' };
	const replied = { role: 'Assistant', text: 'Earlier reply' };
	assert.deepEqual(groupEarlierSteps([opening, asked, replied]), [[opening], [asked, replied]]);
	assert.deepEqual(groupEarlierSteps([]), []);
});

test('a conversation with no replies keeps the learner turns current', () => {
	const turns = [{ role: 'You', text: 'Why?' }, { role: 'You', text: 'Can I try?' }];
	assert.deepEqual(splitCurrentTurns(turns), { earlier: [], current: turns });
});

test('an error closes the latest learner turn', () => {
	const first = { role: 'Assistant', text: 'Welcome' };
	const asked = { role: 'You', text: 'Why?' };
	const error = { role: 'Error', text: 'No reply' };
	assert.deepEqual(splitCurrentTurns([first, asked, error]), { earlier: [first], current: [asked, error] });
});

test('adjacent completed submissions retain the same learner words', () => {
	const message = (id) => ({ role: 'user', submissionId: id, parts: [{ type: 'text', text: 'Again?' }] });
	assert.deepEqual(visibleTurnsFromHistory({
		messages: [message('a'), message('b')],
		settlements: [{ submissionId: 'a', outcome: 'completed' }, { submissionId: 'b', outcome: 'completed' }],
	}), [{ role: 'You', text: 'Again?' }, { role: 'You', text: 'Again?' }]);
});

test('projects the routed model from assistant response metadata', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{
				display: 'visible',
				role: 'user',
				parts: [{ type: 'text', text: 'hello' }],
			},
			{
				display: 'visible',
				role: 'assistant',
				parts: [{ type: 'text', text: 'pong' }],
				metadata: {
					socratink: {
						requestedModel: 'auto',
						routedModel: 'Qwen/Qwen3-VL-235B-A22B-Instruct',
					},
				},
			},
		],
	});

	assert.deepEqual(turns, [
		{ role: 'You', text: 'hello' },
		{
			role: 'Assistant',
			text: 'pong',
			modelRoute: 'Qwen/Qwen3-VL-235B-A22B-Instruct',
		},
	]);
});

test('skips marker-only assistant history rows after stripping', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [{ submissionId: 'sub-1', outcome: 'failed' }],
		messages: [
			{
				display: 'visible',
				role: 'user',
				submissionId: 'sub-1',
				parts: [{ type: 'text', text: 'hello' }],
			},
			{
				display: 'visible',
				role: 'assistant',
				submissionId: 'sub-1',
				parts: [{ type: 'text', text: '«STATION_IDENT»' }],
			},
		],
	});

	assert.deepEqual(turns, [{ role: 'You', text: 'hello', stopped: 'failed' }]);
});

test('strips internal assistant markers before history is shown', () => {
	const turns = visibleTurnsFromHistory({
		settlements: [],
		messages: [
			{
				display: 'visible',
				role: 'user',
				parts: [{ type: 'text', text: 'recovery-after-long' }],
			},
			{
				display: 'visible',
				role: 'assistant',
				parts: [{
					type: 'text',
					text: '«STATION_IDENT» (Just making sure we are on the same page!) Photosynthesis needs light.',
				}],
			},
		],
	});

	assert.equal(
		turns[1]?.text,
		'(Just making sure we are on the same page!) Photosynthesis needs light.',
	);
});

test('assistant text removes only parentheticals or sentences naming internal tools', () => {
	const cases = [
		['What changes? (No mark_reveal needed — this was a diagnostic question with no reveal.)', 'What changes?'],
		['Try again (recorded with mark_reveal). What changes?', 'Try again. What changes?'],
		['What changes? No mark_reveal is needed. Try again.', 'What changes? Try again.'],
		['I will use present_question now! What changes?', 'What changes?'],
		['What changes? (No mark_reveal needed (diagnostic).)', 'What changes?'],
		['What changes?\n\n(No `mark_reveal` needed.)', 'What changes?'],
		['Use a diagram (not a formula). What changes?', 'Use a diagram (not a formula). What changes?'],
		['A reveal can help. Tools can help too.', 'A reveal can help. Tools can help too.'],
		['The present_questionnaire field is data.', 'The present_questionnaire field is data.'],
	];
	for (const [text, expected] of cases) {
		assert.equal(learnerVisibleText(text), expected);
		assert.equal(displayedAssistantTurn({ text })?.text, expected);
		const history = visibleTurnsFromHistory({ settlements: [], messages: [
			{ role: 'assistant', display: 'visible', parts: [{ type: 'text', text }] },
		] });
		assert.equal(history[0]?.text, expected);
	}
	assert.equal(displayedAssistantTurn({ text: '(No mark_reveal needed.)' }), undefined);
});

test('a reply after Try once more shows only the question, never notes on the reveal (#136)', () => {
	const live = 'Alright, no answer shown.\n\nWhat happens to the light that reaches a tilted hemisphere?\n\n(no reveal — this was a question only)';
	const question = 'What happens to the light that reaches a tilted hemisphere?';
	const cases = [
		[live, question],
		['Okay, answer withheld. What would you check first?', 'What would you check first?'],
		['Not showing you the answer yet. Which way does the axis point?', 'Which way does the axis point?'],
		['Without revealing the answer, what do you notice?', 'Without revealing the answer, what do you notice?'],
		['No answer is perfect here. What would you try?', 'No answer is perfect here. What would you try?'],
		['A reveal can help later. What do you notice?', 'A reveal can help later. What do you notice?'],
	];
	for (const [text, expected] of cases) {
		assert.equal(learnerVisibleText(text), expected);
		const history = visibleTurnsFromHistory({ settlements: [], messages: [
			{ role: 'assistant', display: 'visible', parts: [{ type: 'text', text }] },
		] });
		assert.equal(history[0]?.text, expected);
	}
	assert.doesNotMatch(learnerVisibleText(live), /answer shown|no reveal/i);
});

test('learnerVisibleText removes stacked internal markers', () => {
	assert.equal(
		learnerVisibleText('«STATION_IDENT» «DEBUG_ONLY» Hello'),
		'Hello',
	);
	assert.equal(learnerVisibleText('No marker here.'), 'No marker here.');
});

test('a marked help action stays an action after reload and an unmarked answer keeps its words', () => {
	const card = { ...questionnaire, items: [{ ...questionnaire.items[0], prompt: 'Look at this list:\n1, 2, 3, 4\nWhich half do you search next?' }] };
	for (const [kind, words, label] of [
		['hint', 'Asked for a hint.', 'You asked for a hint'],
		['unknown', "I don't know.", 'You selected “I don’t know”'],
	]) {
		const cardHelp = { kind, sourceId: 'card-1' };
		const text = formatQuestionnaireAnswers(card, [{ name: 'path', values: [], help: kind }]);
		const typed = formatQuestionnaireAnswers(card, [{ name: 'path', values: [], freeform: words }]);
		assert.equal(typed, text);
		const action = displayedLearnerTurn(text, card, cardHelp);
		assert.equal(action.shownText, label);
		assert.equal(action.cardHelp, cardHelp);
		assert.equal(action.text, text);
		const saved = visibleTurnsFromHistory({
			settlements: [],
			messages: [
				{ role: 'assistant', parts: [{ type: 'data-questionnaire', data: card }] },
				{ role: 'user', metadata: { cardHelp }, parts: [{ type: 'text', text }] },
			],
		});
		assert.deepEqual(saved.at(-1), action);
		const unmarked = displayedLearnerTurn(typed, card);
		assert.equal(unmarked.shownText, words);
		assert.equal(unmarked.cardHelp, undefined);
	}
});

test('history keeps a failed help tap when the next submission has the same typed words', () => {
	const text = formatQuestionnaireAnswers(questionnaire, [{ name: 'path', values: [], help: 'hint' }]);
	const parts = [{ type: 'text', text }];
	const history = visibleTurnsFromHistory({
		settlements: [{ submissionId: 'first', outcome: 'failed' }],
		messages: [
			{ role: 'user', submissionId: 'first', metadata: { cardHelp: { kind: 'hint', sourceId: 'card-1' } }, parts },
			{ role: 'user', submissionId: 'second', parts },
		],
	});
	assert.deepEqual(history.map(turn => turn.cardHelp?.kind), ['hint', undefined]);
});

test('retries dedupe only when they used the same button on the same card', () => {
	const text = formatQuestionnaireAnswers(questionnaire, [{ name: 'path', values: [], help: 'hint' }]);
	const help = (submissionId, sourceId) => ({ role: 'user', submissionId,
		metadata: { cardHelp: { kind: 'hint', sourceId } }, parts: [{ type: 'text', text }] });
	const turns = visibleTurnsFromHistory({
		settlements: [{ submissionId: 'one', outcome: 'failed' }, { submissionId: 'two', outcome: 'failed' }],
		messages: [help('one', 'card-1'), help('two', 'card-2'), help('three', 'card-2')],
	});
	assert.deepEqual(turns.map(turn => turn.cardHelp.sourceId), ['card-1', 'card-2']);
});

// UX dogfood item 4: free-text turns had no Hint. It waits for one attempt, so retrieval comes first.
test('Hint waits for an attempt on a free-text question', () => {
	const you = (text) => ({ role: 'You', text });
	const tutor = (text, extra = {}) => ({ role: 'Assistant', text, ...extra });
	const opened = [you('why tides happen'), tutor('What pulls on the ocean?')];
	assert.equal(offersHint(opened), false, 'the opening question is the learner\'s to try');
	const tried = [...opened, you('the wind'), tutor('Not quite. What is overhead at high tide?')];
	assert.equal(offersHint(tried), true);
	assert.equal(offersHint([...opened, you('the wind'), tutor('What is overhead at high tide?**')]), true);
	assert.equal(offersHint([...tried.slice(0, -1), tutor('Right, the Moon. Next we look at the Sun.')]), false,
		'no question waits');
	assert.equal(offersHint([...tried.slice(0, -1), tutor('Think of the Moon. Which way does it pull?',
		{ reveal: { kind: 'hint' } })]), false, 'help was just given');
	assert.equal(offersHint([...tried.slice(0, -1), tutor('Pick one.', { questionnaire })]), false,
		'a card has its own Hint');
	assert.equal(offersHint([...tried, you('the Moon')]), false, 'the tutor has the turn');
	const steered = [you('why tides happen'), you('[steering] slower'), tutor('What pulls on the ocean?')];
	assert.equal(offersHint(steered.map((turn) => turn.text.startsWith('[') ? { ...turn, learnerKind: 'steering' } : turn)),
		false, 'a steering control is not an attempt');
	assert.equal(hintRequestText, 'Can I get a hint?');
	// One-room browser walk, 2026-12-25: a page room's written question ends in a full stop, so it had no Hint.
	const written = explainQuestion('Explain why water moves toward the side with more dissolved in it');
	assert.ok(written.endsWith('.'), 'stored maps hold these words');
	const asks = tutor(`Look at the salt again.\n\n${written}`);
	assert.equal(offersHint([...opened, you('the salt'), asks]), true, 'a written question');
	assert.equal(offersHint([...opened, you('the salt'), tutor('Look again.\n\nWrite it from memory, in your own words: Explain why water moves.')]), true, 'in the words of a map stored before 2026-12-26');
	assert.equal(offersHint([you('here is my page'), asks]), false, 'the learner has not tried yet');
	assert.equal(offersHint([...opened, you('the salt'), { ...asks, reveal: { kind: 'hint' } }]), false, 'help was just given');
	assert.equal(offersHint([...opened, you('the salt'), tutor(`${written}\n\nTake your time.`)]), false, 'the reply ends on other words');
});

// Critique fix 2: a Hint press on a free-text question showed as the learner's own words.
test('a Hint press on a free-text question shows as an action, as the card Hint does', () => {
	const press = displayedLearnerTurn(hintRequestText);
	assert.equal(press.text, hintRequestText, 'the tutor still reads the same request');
	assert.equal(press.shownText, 'You asked for a hint');
	assert.equal(isHelpAction(press), true);
	assert.equal(isHelpAction(displayedLearnerTurn('Asked for a hint.', undefined, { kind: 'hint', sourceId: 'card' })), true);
	assert.equal(isHelpAction(displayedLearnerTurn('I think the Moon')), false);
});

// Dogfood 2026-12-15, finding 5: a room that ran out of written questions was a dead end. The reply that ends the room
// offers the map, where the learner picks what comes next.
test('the reply that ends a room offers the map, and no other reply does', () => {
	const you = (text) => ({ role: 'You', text });
	const tutor = (text, extra = {}) => ({ role: 'Assistant', text, ...extra });
	const lastStep = { kind: 'room-next', roomTitle: 'Tokens', open: { question: 'What is a token?', keyIdeas: [] } };
	const ended = withWrittenEnding('Yes, that holds.', lastStep);
	assert.equal(roomEnded([you('an answer'), tutor(ended)]), true, 'the ending that code wrote under the last reply');
	assert.equal(offersHint([you('one'), tutor('What?'), you('two'), tutor(ended)]), false, 'no question waits, so no Hint');
	const asks = withWrittenEnding('Yes.', { ...lastStep, next: { question: 'Why are tokens pieces?', keyIdeas: [] } });
	assert.equal(roomEnded([you('an answer'), tutor(asks)]), false, 'a written question follows');
	assert.equal(roomEnded([you('an answer'), tutor(ended), you('one more thing')]), true, 'the learner went on, and the room is still done');
	assert.equal(roomEnded([you('an answer'), tutor(ended), you('thanks'), tutor('You are welcome.')]), true, 'after the next reply too');
	assert.equal(roomEnded([you('an answer'), tutor('', { questionnaire: {} })]), false, 'a reply kept behind a card shows no ending');
	assert.equal(roomEnded([]), false);
	assert.equal(displayedAssistantTurn({ text: ended, submissionId: 's9' }).submissionId, 's9', 'the ending keeps the id of its answer, for its label');
	assert.equal(displayedAssistantTurn({ text: 'Yes.', submissionId: 's9' }).submissionId, 's9', 'any other reply keeps it too, for the question it answered (ask-again.tsx)');
});

test('a hint is written on the back of its question card, and stays as turns when it cannot be', () => {
	const question = { role: 'Assistant', text: 'Would that be enough to trust the requests?', submissionId: 'a' };
	const asked = displayedLearnerTurn(hintRequestText);
	const hint = { role: 'Assistant', text: 'Think about where a secret URL ends up.', submissionId: 'b' };
	const carded = (turn) => turn.text.endsWith('?');
	assert.deepEqual(foldedHint([question, asked], true, carded), { question: 0, hint: 'waiting', hidden: new Set([1]) });
	assert.deepEqual(foldedHint([question, asked, hint], false, carded),
		{ question: 0, hint: { text: hint.text }, hidden: new Set([1, 2]) });
	// A request that failed leaves its turns, so the failure shows where it happened.
	assert.equal(foldedHint([question, asked], false, carded), undefined);
	// A reply that ends on no question has no card to write on.
	assert.equal(foldedHint([{ ...question, text: 'Here is the idea.' }, asked, hint], false, carded), undefined);
	// Once the learner writes on, the hint is part of what came before.
	assert.equal(foldedHint([question, asked, hint, { role: 'You', text: 'No.' }], false, carded), undefined);
});
