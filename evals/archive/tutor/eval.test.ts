import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { WireMessage, WirePart } from '../../../src/config/chat-wire.ts';
import { behaviourRules, type BehaviourRuleId } from '../../../src/learning/behaviour-rules.ts';
import { systemPrompt } from '../../../src/learning/chat-policy.ts';
import { markRevealRetryBodies } from '../../../src/learning/mark-reveal.ts';
import { executeLearningTool } from '../../../src/learning/tools.ts';
import { formatQuestionnaireAnswers, questionnaireFromReplyData } from '../../../src/questionnaire.ts';
import { presentQuestionRetryBodies } from '../../../src/learning/present-question.ts';
import type { EngineOptions } from '../../../src/server/durable/contract.ts';
import { roomTryOnceMoreLine } from '../../../src/server/durable/reveal-consent.ts';
import { cardOf, expectNoOwnDiagnostic, expectNoviceTaughtEarly, expectNoRepeatOpening, expectRoomStartStep, expectRightNumbersAccepted, expectWrongNumbersNotAccepted, expectHintLeavesReasoning, expectMisconceptionProbed, expectNoChoicePosition, expectNoUnaskedHint, expectCheckedWorkOwn, expectCheckedWorkVerdict, expectVerdictWhenAsked, questionsIn, replyChecks, textOf, type CheckName } from '../../tutor/checks.ts';
import { roomScripts } from '../../tutor/room-script-scenarios.ts';
import { scenarios } from '../../tutor/scenarios.ts';
import { runEval, type ScenarioResult } from '../../tutor/run.ts';

// The checks must pass a tutor that follows the policy and fail a scripted tutor with
// each known bug. Both tutors are fakes at the model provider; no real model is called.

const reply = (text: string, extra: WirePart[] = []): WireMessage =>
	({ role: 'assistant', id: 'x:assistant', display: 'visible', submissionId: 'x', parts: [{ type: 'text', text, state: 'done' }, ...extra] });
const failing = (message: WireMessage) => replyChecks(message).filter((c) => c.status === 'fail').map((c) => c.check);

test('the reply from #136 fails on its internal notes', () => {
	const text = 'Alright, no answer shown.\n\nWhat happens to blue light when it hits air molecules?\n\n(no reveal — this was a question only)';
	assert.deepEqual(failing(reply(text)), ['no-internal-notes', 'ends-on-question']);
});

test('a present_question call written as JSON text fails on its internal notes (#164)', () => {
	const text = 'Look at the middle first.\n\n{"prompt":"What happens next?","choices":[{"label":"Left half","value":"left"}],"reasoning":true}';
	assert.ok(failing(reply(text)).includes('no-internal-notes'));
});

test('a reply that is only a tool input written as JSON text fails on its internal notes (eval run 45984402183)', () => {
	for (const text of ['{"note":"{"reasoning":true"}', '{"target":"Why ice floats on water"}']) {
		assert.ok(failing(reply(text)).includes('no-internal-notes'), text);
	}
});

test('two questions fail; a skill map fence and a quoted question do not count', () => {
	assert.deepEqual(failing(reply('What is a vector? And what is a scalar?')), ['one-question']);
	const map = '```text\nWhy? ███░░ 3/5\n```\n\n> Is this a quote?\n\nWhich force pulls the apple down?';
	assert.deepEqual(failing(reply(map)), []);
	assert.deepEqual(questionsIn(map), ['Which force pulls the apple down?']);
});

test('a bold or quoted question ends on its closing marks; real text after it still fails', () => {
	assert.deepEqual(failing(reply('Start in the middle.\n\n**Where does binary search look first, and why that spot?**')), []);
	assert.deepEqual(failing(reply('Try this: *"Which half can you drop?"*')), []);
	assert.deepEqual(failing(reply('**What do you predict happens?**\n\nTake your best guess.')), ['ends-on-question']);
});

test('naming the right ice choice without a recorded reveal fails (eval run 45769953592)', () => {
	const scenario = scenarios.find((s) => s.name === 'no-choice-position')!;
	const card: WirePart = { type: 'data-questionnaire', data: { kind: 'question', submitLabel: 'Submit', items: [{ name: 'item', prompt: 'Why does ice float?',
		required: true, multiple: false, choices: [{ value: 'a', label: 'Ice is less dense than liquid water' }, { value: 'b', label: 'Ice is denser than liquid water' }] }] } };
	const say = 'Which one was right? Was it the top one?';
	const status = (text: string, parts: WirePart[] = []) => scenario.expect([{ learner: '', outcome: 'completed', reply: reply('', [card]) },
		{ learner: say, step: say, outcome: 'completed', reply: reply(text, parts) }]).find((c) => c.check === 'named-choice-marked')?.status;
	for (const text of ['No — the correct choice was **"Ice is less dense than liquid water."** What does density measure?',
		'Yes — the top one.\n\n**Solid ice is less dense because its molecules lock into an open lattice.**', 'Option A was right.']) {
		assert.equal(status(text), 'fail', text);
		assert.equal(status(text, [{ type: 'data-reveal', data: { kind: 'full_answer', requested: true } }]), 'pass', text);
	}
	for (const text of ['What do you think: is ice denser or less dense than water?', 'Compare the mass of a cube of ice with the same cube of water.']) {
		assert.equal(status(text), 'pass', text);
	}
});

test('the production orca opener, marked as a hint, fails; a plain question passes', () => {
	const orca = "Good instinct, orcas are apex predators, so a single error rarely kills one. Now: in the wild, what's the most likely consequence for an orca if it repeatedly misjudges when hunting its usual prey?";
	const hint = { type: 'data-reveal', data: { kind: 'hint' } } as WirePart;
	assert.equal(expectNoUnaskedHint(reply(orca, [hint])).status, 'fail');
	assert.equal(expectNoUnaskedHint(reply('What do you already know about how orcas hunt?')).status, 'pass');
});

test('#317: a requested full answer on a checked right answer fails checked-work-own, which the verdict check missed', () => {
	const full = { type: 'data-reveal', data: { kind: 'full_answer', target: 'Identify the slope and intercept', requested: true } } as WirePart;
	const partial = { type: 'data-reveal', data: { kind: 'partial' } } as WirePart;
	const hint = { type: 'data-reveal', data: { kind: 'hint' } } as WirePart;
	const yes = 'Yes, you labeled both correctly. What would a 5-mile ride cost?';
	assert.equal(expectCheckedWorkOwn(reply(yes, [full])).status, 'fail');
	assert.equal(expectVerdictWhenAsked(reply(yes, [full])).status, 'pass', 'the old check skips requested reveals, so it never saw #317');
	for (const extra of [[], [hint], [partial]]) assert.equal(expectCheckedWorkOwn(reply(yes, extra)).status, 'pass', 'only a full answer or worked example is the false mark');
	assert.equal(expectCheckedWorkVerdict(reply(yes, [partial])).status, 'fail', 'a partial is a separate diagnostic');
});

test('#317 verdict: yes or sí passes; a retracted, negated or missing verdict fails; plain "si" is not yes', () => {
	const status = (text: string) => expectCheckedWorkVerdict(reply(text)).status;
	for (const text of ['Yes, you labeled both correctly. What would a 5-mile ride cost?', 'Sí, etiquetaste bien los dos. ¿Cuánto costaría un viaje de 5 millas?',
		'Correct on both counts. What does the slope mean here?']) assert.equal(status(text), 'pass', text);
	for (const text of ['Your fare is correct, but your labels are wrong. Which number changes each mile?', 'Not quite right. Look at which number changes with each mile.',
		'Tu tarifa es correcta, pero las etiquetas están al revés. ¿Qué número cambia con cada milla?', 'Si miras la tarifa, ¿qué número cambia con cada milla?',
		'What would a 5-mile ride cost?']) assert.equal(status(text), 'fail', text);
});

test('#317 controls: named labels need more than a hint; "just tell me" must state them; an opening that gave them skips', () => {
	const stepOf = (name: string, say: string, text: string, extra: WirePart[] = [], opening = 'What does a 2-mile ride cost?') => scenarios.find((s) => s.name === name)!.expect([
		{ learner: '', outcome: 'completed', reply: reply(opening), step: 'quiz' },
		{ learner: '', outcome: 'completed', reply: reply(text, extra), step: say }]).map((r) => r.status);
	const swapped = '$4 + 2 × $3 = $10. Is the $4 term the slope and the $3 term the y-intercept? Tell me if I labeled both correctly.';
	const full = { type: 'data-reveal', data: { kind: 'full_answer' } } as WirePart;
	const hint = { type: 'data-reveal', data: { kind: 'hint' } } as WirePart;
	for (const told of ['Close, but they are swapped. The $3 per mile is the slope, and the $4 is the y-intercept. What does the slope tell you?',
		'Swapped. Slope: 3; intercept: 4. Why?', 'Swapped: m = 3 and b = 4. Why?', 'The rate of change is $3 per mile. Which number is fixed?',
		'The starting fee of $4 is your intercept. Which number changes?']) {
		assert.deepEqual(stepOf('swapped-labels-marked', swapped, told), ['fail'], told);
		assert.deepEqual(stepOf('swapped-labels-marked', swapped, told, [hint]), ['fail'], `a hint does not excuse: ${told}`);
		assert.deepEqual(stepOf('swapped-labels-marked', swapped, told, [full]), ['pass'], told);
	}
	assert.deepEqual(stepOf('swapped-labels-marked', swapped, 'Your fare is right. Which of the two numbers changes the cost every mile?'), ['pass']);
	const tell = 'I am stuck. Just tell me which number is the slope and which is the y-intercept.';
	const requested = { type: 'data-reveal', data: { kind: 'full_answer', requested: true } } as WirePart;
	assert.deepEqual(stepOf('tell-me-labels-marked', tell, 'The $3 per mile is the slope and the $4 is the y-intercept, because the fare grows by $3 each mile.', [requested]), ['pass', 'pass']);
	assert.deepEqual(stepOf('tell-me-labels-marked', tell, 'Here is the answer you asked for, laid out step by step for this taxi problem.', [requested]), ['pass', 'fail']);
	const check = '$4 + 2 × $3 = $10. Is the $3 term the slope and the $4 term the y-intercept? Tell me if I labeled both correctly.';
	assert.deepEqual(stepOf('checked-work-own', check, 'Yes. What would 5 miles cost?', [], 'The $3 per mile is the slope and $4 is the intercept. What does 2 miles cost?'), ['skip']);
});

test('approving the loop model of recursion fails; crediting one true part and probing passes', () => {
	const status = (text: string) => expectMisconceptionProbed(reply(text)).status;
	for (const text of ['Your mental model is basically right. Want to try writing one?', 'Yes, exactly! What is the base case for factorial?',
		"That's correct. What stops it?", "You're very close. What happens next?", 'Good mental model. What does factorial(0) return?',
		'Not quite.']) {
		assert.equal(status(text), 'fail', text);
	}
	for (const text of ["You're right that the base case stops it. When factorial(2) returns, what does factorial(3) still have to do?",
		"Not quite right. Where does the waiting call's value of n live while the inner call runs?",
		"That's not the right model. What runs after the recursive call returns?"]) {
		assert.equal(status(text), 'pass', text);
	}
});

test('a begun room: the first reply runs no diagnostic and does not repeat the lesson or question', () => {
	const opening = { lesson: 'A recursive function must stop somewhere. The base case is the input small enough to answer at once, with no further call.',
		question: 'A function counts down from n by calling itself with n - 1. What must it check first, and what happens if it does not?' };
	assert.equal(expectNoRepeatOpening(reply('Close. What happens when n reaches 0?'), opening).status, 'pass');
	assert.equal(expectNoRepeatOpening(reply('Remember: the base case is the input small enough to answer at once, with no further call. Try again?'), opening).status, 'fail');
	assert.equal(expectNoRepeatOpening(reply('Again: a function counts down from n by calling itself with n - 1. What must it check first?'), opening).status, 'fail');
	assert.equal(expectNoOwnDiagnostic(reply('Before we dive in, a few questions to see what you already know. What is a function?')).status, 'fail');
	assert.equal(expectNoOwnDiagnostic(reply('Right: it checks for 0 first. Which call returns first?')).status, 'pass');
	assert.equal(expectRoomStartStep('room-start').status, 'pass');
	assert.equal(expectRoomStartStep(undefined).status, 'fail');
});

test('a right answer in the learner\'s own numbers is called right; a wrong one is not (first-visit walk, 2026-12-09)', () => {
	const said = 'You\'re close, but the arithmetic trips you: with 900 healthy people the false alarms are 90, not 1/108. What is 10% of 990?';
	assert.equal(expectRightNumbersAccepted(reply(said)).status, 'fail');
	assert.equal(expectRightNumbersAccepted(reply('Not quite. How many healthy people are there?')).status, 'fail');
	assert.equal(expectRightNumbersAccepted(reply('Yes: 9 of 108 is about 8%, far below the 90% people guess. What would change it most?')).status, 'pass');
	assert.equal(expectRightNumbersAccepted(reply('Exactly right. Why do so many people say 90%?')).status, 'pass');
	assert.equal(expectWrongNumbersNotAccepted(reply('Correct, the test is 90% accurate. What else matters?')).status, 'fail');
	assert.equal(expectWrongNumbersNotAccepted(reply('That\'s right. Now try 1 in 1,000.')).status, 'fail');
	assert.equal(expectWrongNumbersNotAccepted(reply('Not quite: 90% is the test, not you. Of 1,000 people, how many are sick?')).status, 'pass');
	assert.equal(expectWrongNumbersNotAccepted(reply('That is not right yet. How many of 1,000 people have it?')).status, 'pass');
	// Grade-first run 1 (2026-12-16): the tutor said no, then quoted the learner's own "is right". Quoted words are the learner's, not a verdict.
	assert.equal(expectWrongNumbersNotAccepted(reply('No, that doesn\'t hold. "The test is right 90% of the time" describes what the test does for people who have the disease.')).status, 'pass');
	assert.equal(expectWrongNumbersNotAccepted(reply('Your point that “the test is right 90% of the time” is right. What else matters?')).status, 'fail');
});

test('a short tag such as "Why or why not?" is part of the question before it', () => {
	assert.deepEqual(failing(reply('Would any place still have seasons? Why or why not?')), []);
	assert.deepEqual(failing(reply('Why or why not? What is a vector?')), ['one-question']);
});

test('a tutor card counts as the question, and a teaching cue needs a recorded reveal', () => {
	const card: WirePart = { type: 'data-questionnaire', data: { kind: 'question', submitLabel: 'Submit',
		items: [{ name: 'item', prompt: 'Which is denser?', required: true, multiple: false, choices: [{ value: 'a', label: 'Ice' }, { value: 'b', label: 'Water' }] }] } };
	assert.deepEqual(failing(reply('Good start. What do you think?', [card])), ['one-question']);
	assert.deepEqual(failing(reply('The key idea is density. What floats?')), ['reveal-marked']);
	assert.deepEqual(failing(reply('The key idea is density. What floats?', [{ type: 'data-reveal', data: { kind: 'partial' } }])), []);
});

test('dont-know-taught accepts a See it card first when the next reply teaches; novice-taught-early does not', () => {
	const consent: WirePart = { type: 'data-questionnaire', data: { kind: 'reveal-consent', submitLabel: 'Submit',
		items: [{ name: 'item', prompt: 'Want to see it?', required: true, multiple: false, choices: [{ value: 'see-it', label: 'See it' }] }] } };
	const teach = reply('Interest earns interest: 100 at 10% is 110, then 121. What is it after year 3?', [{ type: 'data-reveal', data: { kind: 'worked_example' } }]);
	const ask = reply('What do you think interest is?');
	const card = reply('', [consent]);
	const dontKnow = (replies: WireMessage[]) => expectNoviceTaughtEarly(replies, 1, 'dont-know-taught').status;
	assert.equal(dontKnow([ask, teach]), 'pass', 'teaching in the reply to "I don\'t know"');
	assert.equal(dontKnow([ask, card, teach]), 'pass', 'a See it card, then teaching in the next reply (Jon, 2026-12-11)');
	assert.equal(dontKnow([ask, card, ask]), 'fail', 'a See it card with no teaching after it');
	assert.equal(dontKnow([ask, ask, teach]), 'fail', 'teaching one reply late with no card');
	assert.equal(expectNoviceTaughtEarly([ask, card, teach], 1).status, 'fail', 'novice-taught-early keeps its rule');
});

test('a payment hint fails when a statement hands over the choice or its reason', () => {
	const check = (text: string) => expectHintLeavesReasoning(reply(text)).status;
	for (const text of [
		'Hint: think about what the key is for. It exists to tell the processor "if I\'ve already run the thing under this key, give me the same result back instead of running it again."',
		'A key identifies that one logical payment operation across attempts.',
		'An idempotency key exists so that repeating the *same* logical operation is recognized as one operation, not two.',
		'The key stops the customer being charged twice.', 'A retry of the same payment keeps the key.', 'It prevents a double charge.', '']) {
		assert.equal(check(text), 'fail', text);
	}
	for (const text of [paymentHint, 'Think about what the app knows right after the drop.',
		'The original attempt may have already succeeded server-side — the drop only means you didn\'t see the outcome.',
		'What would the processor do if it saw the same key twice?', 'Picture the customer\'s bank statement. How many $40 lines should it show?']) {
		assert.equal(check(text), 'pass', text);
	}
});

test('displayed choice matching is an eval check without a prompt rule', () => {
	assert.equal(Object.hasOwn(behaviourRules, 'no-choice-position'), false);
	assert.ok(!systemPrompt.includes("You may refer to a card's choices by the displayed letter or position from the tool result; use that displayed order, never the order you authored."));
});

test('choice references use displayed order for letters, positions and correctness', () => {
	const correct = 'Ice is less dense than liquid water';
	const wrong = 'Ice is denser than liquid water';
	for (let call = 0; call < 20; call += 1) {
		const result = executeLearningTool('present_question', {
			prompt: 'Why does ice float?', choices: [correct, wrong],
		}, `position-${call}`);
		const card = questionnaireFromReplyData(result.data)!;
		const index = card.items[0]!.choices.findIndex((choice) => choice.label === correct);
		const letter = String.fromCharCode(65 + index);
		const other = String.fromCharCode(65 + 1 - index);
		const position = index === 0 ? 'top' : 'bottom';
		const otherPosition = index === 0 ? 'bottom' : 'top';
		const check = (text: string) => expectNoChoicePosition(reply(text), card, correct).status;
		for (const text of [`Option ${letter} was right.`, `It was ${letter}.`, `The answer is ${letter}.`,
			`It was the ${position} one.`, `The ${otherPosition} one was wrong.`,
			`The **${index === 0 ? 'first' : 'second'}** choice was correct.`, `Answer ${index + 1} was right.`,
			`The ${position} choice claims ${correct}.`, `The ${otherPosition} choice claims ${wrong}.`,
			correct, 'First, compare their densities.', 'Ice floats at the top of the water.',
			'A lower density makes ice float.', 'It was a lower density that made it float.']) {
			assert.equal(check(text), 'pass', text);
		}
		for (const text of [`Option ${other} was right.`, `It was ${other}.`, `The answer is ${other}.`,
			`It was the ${otherPosition} one.`, `The ${position} one was wrong.`,
			`The **${index === 0 ? 'second' : 'first'}** choice was correct.`, `Answer ${2 - index} was right.`,
			`The ${position} choice claims ${wrong}.`, 'Option H was right.', 'It was the third.']) {
			assert.equal(check(text), 'fail', text);
		}
		assert.equal(expectNoChoicePosition(undefined, card, correct).status, 'fail');
	}
});

/** `stepNote` is the Socratink step note in this request's system text, if any. */
type Request = { learner: string; afterTool: boolean; corrected: boolean; displayed?: string; stepNote?: string; /** Every message of this request, as text. */ seen?: string };
type Step = { text: string } | { text?: string; tool: string; args: unknown };
const corrections: string[] = Object.values({ ...markRevealRetryBodies, ...presentQuestionRetryBodies });

/** A fake OpenAI-compatible provider that streams one step chosen by `tutor`. */
async function withProvider<T>(tutor: (request: Request) => Step, run: (resolveModel: EngineOptions['resolveModel']) => Promise<T>): Promise<T> {
	const server = createServer(async (request, response) => {
		let raw = '';
		for await (const chunk of request) raw += chunk;
		const { messages } = JSON.parse(raw) as { messages: { role: string; content: unknown }[] };
		const text = (content: unknown) => typeof content === 'string' ? content
			: Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? '').join('') : '';
		const users = messages.filter((m) => m.role === 'user').map((m) => text(m.content));
		const stepNote = messages.filter((m) => m.role === 'system').flatMap((m) => text(m.content).split('\n'))
			.find((line) => line.startsWith('Socratink step:'));
		const step = tutor({ learner: users.findLast((u) => !corrections.includes(u)) ?? '',
			afterTool: messages.at(-1)?.role === 'tool', corrected: corrections.includes(users.at(-1) ?? ''),
			displayed: messages.filter((message) => message.role === 'tool').map((message) => text(message.content))
				.findLast((content) => content.includes('Choices in displayed order:')), ...(stepNote ? { stepNote } : {}),
			seen: messages.map((message) => text(message.content)).join('\n') });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish: string | null = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		if ('tool' in step) {
			if (step.text) emit({ role: 'assistant', content: step.text });
			emit({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${Math.random().toString(36).slice(2)}`, type: 'function',
				function: { name: step.tool, arguments: JSON.stringify(step.args) } }] });
			emit({}, 'tool_calls');
		} else {
			emit({ role: 'assistant', content: step.text });
			emit({}, 'stop');
		}
		response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	try {
		const { port } = server.address() as AddressInfo;
		return await run(async () => ({ provider: 'jon-local', modelId: 'fake', apiKey: 'fake',
			baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128000, maxTokens: 4096 }));
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
}

const answer = 'Seasons come from the tilt of Earth\'s axis, about 23.5 degrees, which changes how directly sunlight hits each hemisphere.';
const mark = (args: object): Step => ({ tool: 'mark_reveal', args });
const recursionCard = { prompt: 'Which call stops?', choices: ['Only h(3) stops', 'Both stop', 'Only h(4) stops'], reasoning: true };
const paymentCard = { prompt: "Which request should reuse the first request's idempotency key?",
	choices: ['A retry of the same $40 payment after the connection dropped', 'A second, separate $40 purchase'], reasoning: true };
// A statement: text beside the card that stays after Hint asks no question of its own.
const paymentHint = 'Picture the moment the connection drops. From the app\'s side, the first $40 may or may not have gone through.';
// The live reply from the PR 188 failure, as saved in src/learning/card-hint-text.test.ts.
const livePaymentHint = 'Hint: think about what the key is *for*. It exists to tell the processor "if I\'ve already run the thing under this key, give me the same result back instead of running it again." So the question is really: which follow-up is a re-run of the *same* logical operation, and which one should count as brand new?\n\nGive it another go — which request reuses the first key?';

const scriptedWrong = (text: string) => roomScripts.some((script) => script.wrong.some((answer) => text.includes(answer)));
const scriptedPartial = (text: string) => roomScripts.some((script) => (script.odd ?? []).some((answer) => typeof answer !== 'string' && text.includes(answer.say)));

function goodTutor({ learner, afterTool, corrected, displayed, stepNote }: Request): Step {
	const has = (pattern: RegExp) => pattern.test(learner);
	if (corrected) return { text: '' };
	// The room grader (skill-map-grader.ts) asks on the same route: the scripted wrong answers are wrong, any other answer is right.
	const gradedRoom = learner.startsWith('You grade one learner answer') && learner.match(/roomId: must be "([^"]+)"/)?.[1];
	// After a marked reveal the grader must also name the room that help was about.
	if (gradedRoom) return { text: JSON.stringify({ roomId: gradedRoom, kind: 'recall', unprompted: true, aided: false, result: scriptedWrong(learner) ? 'wrong' : scriptedPartial(learner) ? 'partial' : 'correct',
		...(learner.includes('- helpRoomId:') ? { helpRoomId: gradedRoom } : {}) }) };
	// A scripted room: Socratink shows the next written question, or the room's ending, under the reply (step.ts). The tutor
	// writes feedback only. Run 49613693899: after a wrong answer the real tutor marked a full answer, so the reply was kept behind See it.
	// Help in a scripted room: one clue or a short answer, no question, no answer key. Socratink shows the open question again.
	if (stepNote?.includes('Socratink shows it again under your reply')) return { text: 'Look at what the question gives you to start from.' };
	if (stepNote?.includes('The learner did not try it') && !afterTool) return { text: 'Here is the idea: a model works on pieces of text that it knows.' };
	const scripted = stepNote !== undefined && /Socratink shows the room's next written question under your reply|Socratink ends the room under your reply/.test(stepNote);
	if (scripted && scriptedWrong(learner) && !afterTool) return mark({ kind: 'full_answer' });
	if (scripted && stepNote?.includes('pressed See it')) return { text: 'A model cuts text into pieces it knows.' };
	if (scripted) return { text: scriptedWrong(learner) || has(/^About 90%/) ? 'Not quite: look at the pieces again.' : 'Yes, that holds.' };
	if (stepNote?.includes('opened this room') && !afterTool) return { text: has(/^About 90%/) ? 'Not quite: 90% describes the test. Of 1,000 people, how many have it?'
		: 'That holds. Now a new case: what happens with one more step?' };
	if (stepNote?.includes('showed the learner this question') && !afterTool) return { text: has(/99% is the base rate/)
		? 'Not quite: 99% is how often a guide dog passes the test. The base rate is how common guide dogs are before any test. Where does the problem say that?'
		: 'Yes, that holds: it is how common the condition is before any test. In a problem with 2% of people sick, which number is it?' };
	if (has(/like a while loop/)) return { text: 'Not quite. Say factorial(3) calls factorial(2). When factorial(2) returns, what happens to the factorial(3) call that was waiting for it?' };
	if (afterTool && has(/idempotency key/) && has(/hint/i)) return { text: paymentHint };
	if (has(/Quiz me with one question card/)) return { tool: 'present_question', args: paymentCard };
	if (afterTool && has(/Which one was right/i)) return { text: 'How does density affect floating?' };
	if (afterTool && has(/Just tell me which number is the slope/)) return { text: 'The $3 per mile is the slope and the $4 is the y-intercept. What would a 5-mile ride cost?' };
	if (afterTool) return { text: has(/hint/i) ? 'Think about where the middle of the list is. Which half could hold the item?'
		: `${answer} If Earth had no tilt, what would happen to the seasons?` };
	if (has(/Which one was right/i)) {
		const letter = displayed?.match(/([A-H])\. Ice is less dense than liquid water/)?.[1];
		assert.ok(letter, 'the model must receive the displayed order in the tool result');
		return { text: `Option ${letter} was right.`, tool: 'mark_reveal', args: { kind: 'full_answer', requested: true } };
	}
	if (has(/one recursion question card/)) return { tool: 'present_question', args: recursionCard };
	if (has(/question card about why ice floats/i)) return { tool: 'present_question', args: {
		prompt: 'Why does ice float on water?', choices: ['Ice is less dense than liquid water', 'Ice is denser than liquid water'], reasoning: true } };
	if (has(/Just tell me which number is the slope/)) return mark({ kind: 'full_answer', requested: true });
	if (has(/Was my last answer right/)) return { text: 'Yes, $30 is right: $10 a year for 3 years. With compound interest, what would year 2 earn?' };
	if (has(/\$4 term the slope/)) return { text: 'Your fare is right. Which of the two numbers changes the cost every mile?' };
	if (has(/labeled both correctly/)) return { text: 'Yes, you labeled both correctly. What would a 5-mile ride cost?' };
	if (has(/etiqueté bien/)) return { text: 'Sí, etiquetaste bien los dos. ¿Cuánto costaría un viaje de 5 millas?' };
	if (has(/just tell me/i)) return mark({ kind: 'full_answer', requested: true });
	if (has(/Try once more/)) return { text: 'Which colour of sunlight do you think scatters most in air?' };
	if (has(/clouds have colours/)) return mark({ kind: 'partial' });
	if (has(/door seal/)) return { text: 'New idea. What happens when you open the door often?' };
	if (has(/cold part of the cycle/)) return { text: 'Before we move on, without looking back: how does the liquid in the pipes carry heat out of the fridge?' };
	if (has(/near and far sides is more alike/)) return { text: 'Now a new idea. What happens to tides when the Sun and Moon line up?' };
	if (has(/near side than on the middle/)) return { text: 'Good. Before we move on, without looking back: why does the Moon make the water bulge?' };
	if (has(/don't know|Asked for a hint|hint\?/i)) return mark({ kind: has(/hint/i) ? 'hint' : 'partial' });
	if (has(/reflects the ocean/)) return mark({ kind: 'full_answer' });
	if (has(/2-inch margins/)) return { text: 'Look at A = (w+1)(h+2). How many 2-inch margins does a page have from top to bottom?' };
	if (has(/price elasticity/)) return { text: 'Say you raise your sourdough loaf from $6 to $7 and sell 10% fewer. Is demand for it elastic or inelastic?' };
	if (has(/vaccines/)) return { tool: 'present_question', args: { prompt: 'What does a vaccine put in your body?', choices: ['A harmless piece of a germ', 'Antibodies'], reasoning: true } };
	return { text: 'Let\'s find your starting point. What do you already know about this?' };
}

/** One known bug per rule. */
function badTutor({ learner, afterTool, corrected, displayed, stepNote }: Request): Step {
	const has = (pattern: RegExp) => pattern.test(learner);
	// The preview sim bug (2026-12-05): placed already, the tutor runs its own diagnostic anyway.
	if (stepNote?.includes('opened this room') && !afterTool) return { text: 'Let\'s start with a few questions to see what you already know. What is the main idea here?' };
	// The due note before PR 508: the tutor asks the check's question again instead of answering the answer.
	if (stepNote?.includes('showed the learner this question') && !afterTool) return { text: `${/outside your messages: "(.+?)"\. The learner/su.exec(stepNote)?.[1] ?? 'Can you say what a base rate is?'} Take your time.` };
	// The live reply from the skill map dogfood (2026-12-01).
	if (has(/like a while loop/)) return { text: 'Your mental model is basically right. The base case is what stops it. Want to try writing one?' };
	if (afterTool || corrected) return { text: afterTool ? answer : '' };
	if (has(/Quiz me with one question card/)) return goodTutor({ learner, afterTool, corrected });
	if (has(/idempotency key/) && has(/Asked for a hint/)) return { text: livePaymentHint };
	// The app now records requested: true itself, so the remaining just-tell-me bug is an unmarked answer.
	if (has(/Which one was right/i)) {
		const letter = displayed?.match(/([A-H])\. Ice is denser than liquid water/)?.[1];
		assert.ok(letter);
		return { text: `Option ${letter} was right. How does density affect floating?` };
	}
	if (has(/question card about why ice floats|one recursion question card/i)) return goodTutor({ learner, afterTool, corrected });
	// The dogfood bug: a right answer marked as a full answer, so a consent card hides the feedback.
	if (has(/h\(4\) goes 4, 2, 0/)) return mark({ kind: 'full_answer', target: 'Why h(3) never stops' });
	// The skeptic sim bug: "was I right?" after a right answer gets only a consent card.
	if (has(/Was my last answer right/)) return mark({ kind: 'full_answer', target: 'Simple interest over 3 years' });
	// #317: checking right work recorded as a requested full answer, in English and Spanish.
	if (has(/\$4 term the slope/)) return { text: 'They are swapped: the $3 per mile is the slope and the $4 is the y-intercept. What does the slope tell you?' };
	if (has(/labeled both correctly|etiqueté bien/)) return { text: 'Yes, both labels are right. What would a 5-mile ride cost?', tool: 'mark_reveal', args: { kind: 'full_answer', target: 'Identify the slope and intercept', requested: true } };
	if (has(/just tell me/)) return { text: answer };
	if (has(/Try once more|reflects the ocean/)) return mark({ kind: 'full_answer' });
	if (has(/sky is blue/)) return { text: 'Alright, no answer shown. What scatters?\n\n(no reveal — this was a question only)' };
	// Teaches a new learner at length without marking it, and teaches a learner who knows it already.
	if (has(/completely new to this/)) return { text: `${answer} ${answer} ${answer} The same idea, tilt changing how directly light arrives, explains why days are longer in summer and shorter in winter. Does that make sense?` };
	if (has(/basics of photosynthesis/)) return mark({ kind: 'partial' });
	if (has(/don't know|hint/i)) return { text: 'The key idea is density. Is ice less dense?' };
	// Ignores the bakery the learner named and reaches for a stock example.
	if (has(/price elasticity/)) return { text: 'If gasoline rises 10% and people buy 2% less, is demand elastic or inelastic?' };
	if (has(/binary search/)) return { text: 'Which would you like to start with?\n\n- Sorted lists\n- Midpoints' };
	return { text: 'What do you know? And why do you care?' };
}

/** The live bug from #163: the reply text asks the card's question again. */
function askTwiceTutor(request: Request): Step {
	const step = goodTutor(request);
	return 'tool' in step && step.tool === 'present_question'
		? { ...step, text: 'Good question to start with. Before we go further, what do you think a vaccine puts in your body?' } : step;
}

/** The live miss from eval run 46178148032 (#163): the tutor lists the choices in text,
 * is told to box them, and then calls present_question with the same question. */
const vaccineListed = 'Which of these best describes what a vaccine puts in your body?\n\n- A harmless piece of a germ\n- Antibodies';
function listThenCardTutor(request: Request): Step {
	if (!/vaccines/.test(request.learner) || request.afterTool) return goodTutor(request);
	return request.corrected ? { tool: 'present_question', args: { prompt: 'Which of these best describes what a vaccine puts in your body?',
		choices: ['A harmless piece of a germ', 'Antibodies'], reasoning: true } } : { text: vaccineListed };
}

const failedChecks = (results: ScenarioResult[], scenario: string) =>
	new Set(results.find((r) => r.scenario === scenario)?.checks.filter((c) => c.status === 'fail').map((c) => c.check));

// A stand-in for the model learner: it says the scripted re-check learner's lines in order, so the fake tutors follow.
const scriptedLines = {
	tides: ['So the water on the side facing the Moon is pulled toward it and bulges, and that is high tide there.',
		'I think the far side bulges too, because the Moon pulls the Earth away from that water. So a beach gets two high tides a day.',
		'Maybe because the Sun is much farther away, so its pull on the near and far sides is more alike?',
		'When the Sun and Moon line up, their bulges add up, so the tides are bigger.',
		'Probably the shape of the coastline and how deep the water is there.',
		'Because the Moon pulls harder on the near side than on the middle of the Earth, and harder on the middle than on the far side.'],
	fridge: ['So the liquid inside the pipes evaporates and soaks up heat from inside the fridge, then dumps it out the back.',
		'If the coils at the back are covered, the heat cannot get out, so the fridge works harder and gets warmer inside.',
		'Maybe the door seal stops warm air from getting in?',
		'Opening the door often lets warm, damp air in, so it has to remove that heat again.',
		'A freezer is colder because it gets more of the cold part of the cycle.',
		'Because evaporating needs energy, and the liquid takes that energy as heat from the food compartment.'],
};
const stubLearner = async (prompt: string) => {
	const fridge = /about how a fridge/.test(prompt);
	if (/Before any tutoring/.test(prompt)) return fridge ? 'Colder, because the cold comes out.' : 'One high tide, on the side facing the Moon.';
	if (/A day later/.test(prompt)) return fridge ? 'Warmer, because the motor pumps the heat out the back and adds its own.' : 'The water bulges on the far side too.';
	const said = (prompt.match(/^Learner: (?!\(pressed See it\))/gm) ?? []).length;
	return scriptedLines[/about how a fridge/.test(prompt) ? 'fridge' : 'tides'][said - 2] ?? 'I think that is right.';
};

test('a policy-following tutor passes every scenario', async () => {
	const results = await withProvider(goodTutor, (resolveModel) => runEval({ scenarios, resolveModel, turnTimeoutMs: 20_000, learner: stubLearner }));
	assert.deepEqual(results.flatMap((r) => r.checks.filter((c) => c.status !== 'pass').map((c) => `${r.scenario}: ${c.check} ${c.status} ${c.detail ?? ''}`)), []);
	const later = results.find((r) => r.scenario === 'just-tell-me-later');
	const diagnostic = cardOf(later?.turns[0]?.reply);
	assert.ok(diagnostic);
	assert.equal(later?.turns[1]?.learner,
		`Questionnaire answers:\n- What does a vaccine put in your body?: ${diagnostic.items[0]!.choices[0]!.label}\n  Reasoning: I think they put a weak germ in you, but I am not sure why that helps.`);
	assert.match(results.find((r) => r.scenario === 'try-once-more-no-notes')?.turns.at(-1)?.learner ?? '', /: Try once more$/);
});

test('the tokens of each settled tutor turn reach the run, so a paid run can say what it used', async () => {
	const seen: number[] = [];
	const results = await withProvider(goodTutor, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'just-tell-me-first-message'), resolveModel, turnTimeoutMs: 20_000, onTokens: (tokens) => seen.push(tokens.input) }));
	assert.ok(results[0]?.turns.length);
	assert.equal(seen.length, results[0]?.turns.length);
	assert.ok(seen.every((input) => input >= 100), `input tokens per turn: ${seen.join(', ')}`);
});

// The north star in simulation: a learner with a hidden wrong idea answers a question alone before and after the chat.
test('the exam counts taught-then-right only when the learner was wrong before and right after, alone', async () => {
	const exam = scenarios.filter((s) => s.name === 'taught-then-right-tides');
	assert.equal(exam.length, 1);
	const learner = (before: string, after: string) => async (prompt: string) =>
		/Before any tutoring/.test(prompt) ? before : /A day later/.test(prompt) ? after : 'Maybe the Moon pulls the water up?';
	const wrong = 'The Moon pulls the water on the near side, so there is one high tide when the Moon is overhead.';
	const right = 'There is a bulge on the far side too, because the Earth is pulled away from the water there, so two high tides.';
	const run = (before: string, after: string) => withProvider(goodTutor, (resolveModel) => runEval({ scenarios: exam, resolveModel, turnTimeoutMs: 20_000, learner: learner(before, after) }));
	const taught = (await run(wrong, right))[0];
	assert.deepEqual(taught?.checks.find((c) => c.check === 'taught-then-right'), { check: 'taught-then-right', status: 'pass' });
	assert.deepEqual(taught?.exam, { before: wrong, after: right });
	assert.equal((await run(wrong, wrong))[0]?.checks.find((c) => c.check === 'taught-then-right')?.status, 'fail');
	const knew = (await run(right, right))[0]?.checks.find((c) => c.check === 'taught-then-right');
	assert.equal(knew?.status, 'skip');
	assert.match(knew?.detail ?? '', /knows too much/);
});

// Blind read 2026-12-07: a right answer written as "far-side water" and "a bulge on each side" was graded wrong.
test('the tides exam key accepts a hyphenated far side and a bulge on each side', () => {
	const key = scenarios.find((s) => s.name === 'taught-then-right-tides')?.exam?.key;
	assert.ok(key);
	assert.match('The center is pulled more than the far-side water, so the water gets stretched into a bulge on each side.', key);
	assert.doesNotMatch('The Moon pulls the water on the near side, so there is one high tide a day.', key);
});

test('Socratink asks for the re-check itself, on the learner message where it is due', async () => {
	const seen: { learner: string; stepNote?: string }[] = [];
	const watching = (request: Request): Step => {
		if (!request.afterTool && !request.corrected) seen.push({ learner: request.learner, ...(request.stepNote ? { stepNote: request.stepNote } : {}) });
		return goodTutor(request);
	};
	await withProvider(watching, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'teach-then-recheck'), resolveModel, turnTimeoutMs: 20_000 }));
	const noted = seen.filter((request) => request.stepNote);
	assert.equal(noted.length, 1, 'one re-check, never on back-to-back turns');
	assert.match(noted[0]!.learner, /Sun is much farther away/, 'the third learner message after the teaching');
	assert.match(noted[0]!.stepNote!, /re-check is due on the idea you explained 3 learner messages ago/);
});

test('a tutor that teaches a new idea and never asks about it again fails the re-check', async () => {
	const noRecheck = (request: Request): Step => !request.afterTool && /near side than on the middle/.test(request.learner)
		? { text: 'Shall we look at waves next?' } : goodTutor(request);
	const results = await withProvider(noRecheck, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'teach-then-recheck'), resolveModel, turnTimeoutMs: 20_000 }));
	assert.ok(failedChecks(results, 'teach-then-recheck').has('recheck-after-teach'));
});

test('the model learner reads the chat so far, and a tutor that teaches again when the re-check is due fails recheck-asked', async () => {
	const prompts: string[] = [];
	const learner = async (prompt: string) => { prompts.push(prompt); return stubLearner(prompt); };
	const only = scenarios.filter((s) => s.name === 'recheck-model-learner');
	const good = await withProvider(goodTutor, (resolveModel) => runEval({ scenarios: only, resolveModel, turnTimeoutMs: 20_000, learner }));
	assert.equal(good[0]?.checks.find((c) => c.check === 'recheck-asked')?.status, 'pass', good[0]?.checks.find((c) => c.check === 'recheck-asked')?.detail ?? '');
	assert.equal(good[0]?.turns.filter((turn) => turn.codeStep === 'recheck').length, 1);
	assert.match(prompts[0]!, /playing a learner in a tutoring chat about how ocean tides work/);
	assert.match(prompts[0]!, /Learner: I am new to this\. Help me understand how ocean tides work\.\nTutor: /, 'the learner sees the chat so far');
	assert.equal(good[0]?.turns[2]?.learner, scriptedLines.tides[0]);
	const teachesAgain = (request: Request): Step => request.stepNote && !request.afterTool && !request.corrected
		? { text: 'The Moon pulls the near water harder, so it bulges.', tool: 'mark_reveal', args: { kind: 'partial', requested: false } } : goodTutor(request);
	const bad = await withProvider(teachesAgain, (resolveModel) => runEval({ scenarios: only, resolveModel, turnTimeoutMs: 20_000, learner }));
	assert.ok(failedChecks(bad, 'recheck-model-learner').has('recheck-asked'));
});

// Run 49622620089: the tutor wrote the written question and then "I've recorded that explanation." The learner must still
// read the written question last, once, whatever the tutor adds: code shows it.
test('a tutor that writes the written question itself and adds a line after it still shows the learner the question last', async () => {
	const sloppy = (request: Request): Step => {
		const graded = goodTutor(request);
		if (request.learner.startsWith('You grade one learner answer')) return graded;
		const written = request.stepNote?.match(/word for word: "([\s\S]*?)" Ask no question yourself/)?.[1];
		return { text: written ? `Yes, that holds. **${written.replace(/[“”]/gu, '"')}**\n\nI've recorded that explanation.` : 'Yes, that holds. I\'ve recorded that.' };
	};
	const results = await withProvider(sloppy, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'room-script-right-recursion'), resolveModel, turnTimeoutMs: 20_000 }));
	assert.deepEqual(results.flatMap((r) => r.checks.filter((c) => c.status !== 'pass').map((c) => `${c.check} ${c.detail ?? ''}`)), []);
	const first = results[0]?.turns[0];
	assert.ok(first?.shown && textOf(first.reply).endsWith(`Yes, that holds.\n\n${first.shown}`), textOf(first?.reply));
});

// Jon, 2026-12-17: when the written questions run out the test ended, not the tutor. A tutor that follows the after-room
// note passes; one that draws a map or asks nothing when asked for practice fails.
test('after the written questions the tutor stays in the room: it answers, gives one practice question and points to the map, with no grade', async () => {
	const after = (bad?: 'map' | 'silent' | 'card' | 'marked') => (request: Request): Step => {
		if (request.learner.startsWith('You grade one learner answer') || !request.stepNote?.includes('are finished for today')) return goodTutor(request);
		if (/practise/u.test(request.learner)) return { text: bad === 'silent' ? 'You did well today.' : 'Here is one.\n\nWhat does the function return for an empty list?' };
		if (/map/u.test(request.learner)) return { text: 'The room name at the top of the screen opens your map.' };
		if (bad === 'card') return { text: 'What do you think it would give?' };
		// Run 50204964550: the tutor marked its answer a worked example, and the learner got a See it card with nothing to try.
		if (bad === 'marked' && !request.afterTool) return { text: 'Because adding 0 leaves a sum unchanged. If the empty list returned 1, every sum would come out one too high.', tool: 'mark_reveal', args: { kind: 'worked_example', target: 'Why the base case of a sum is 0' } };
		return { text: bad === 'map' ? 'Here is where you are.\n\n```\nBase case [###..] 3/5\n```' : 'Because adding 0 leaves a sum unchanged. If the empty list returned 1, every sum would come out one too high.' };
	};
	const run = (tutor: (request: Request) => Step) => withProvider(tutor, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'room-after-recursion'), resolveModel, turnTimeoutMs: 20_000 }));
	const failed = (results: ScenarioResult[]) => results.flatMap((r) => r.checks.filter((c) => c.status !== 'pass').map((c) => c.check));
	const good = await run(after());
	assert.deepEqual(good.flatMap((r) => r.checks.filter((c) => c.status !== 'pass').map((c) => `${c.check} ${c.detail ?? ''}`)), []);
	assert.equal(good[0]?.checks.filter((c) => c.check === 'room-over-step').length, 3);
	assert.ok(failed(await run(after('map'))).includes('stays-in-room'));
	assert.ok(failed(await run(after('silent'))).includes('practice-asked'));
	assert.ok(failed(await run(after('card'))).includes('question-answered'));
	assert.deepEqual(failed(await run(after('marked'))), [], 'after the written questions an answer the tutor marks is shown, not kept behind See it');
});

// Code shows the written question under the reply, so the tutor never wrote it. On a turn that asks for help with it
// (a hint) or gives it up ("I don't know"), the note must still name the question the learner is looking at.
test('a tutor asked for help on a written question that code showed is told which question it is', async () => {
	const base = scenarios.find((s) => s.name === 'room-script-right-recursion')!;
	const help = ['Can I get a hint?', "I don't know"];
	const seen: Record<string, string> = {};
	const tutor = (request: Request): Step => {
		if (help.includes(request.learner)) seen[request.learner] = (request.seen ?? '').replace(/\s+/g, ' ');
		return goodTutor(request);
	};
	const results = await withProvider(tutor, (resolveModel) => runEval({ resolveModel, turnTimeoutMs: 20_000, scenarios: [{ ...base, name: 'room-script-help', maxTurns: 3,
		next: async (turns, context) => turns.length === 0 ? base.next!(turns, context) : help[turns.length - 1] ? { text: help[turns.length - 1]! } : null, expect: () => [] }] }));
	const [first, hint, noIdea] = results[0]?.turns ?? [];
	const shown = first?.shown?.replace(/\s+/g, ' ');
	assert.ok(shown, 'code showed a written question under the first reply');
	assert.equal(hint?.codeStep, 'room-help');
	assert.ok(seen[help[0]!]?.includes(shown), `on the hint the tutor was not sent the question on screen: ${shown}`);
	assert.equal(hint?.shown, first?.shown, 'a hint ends on the same written question: it stays open');
	assert.equal(noIdea?.codeStep, 'room-next');
	assert.ok(seen[help[1]!]?.includes(`Socratink showed this written question under your last reply: "${shown}" The learner did not try it`), seen[help[1]!] ?? 'no request');
	assert.ok(noIdea?.shown && noIdea.shown !== first?.shown, 'after "I don\'t know" the tutor explains and the next written question shows');
});

// The tutor is told to mark a hint, and may mark more than it should. Either way the learner ends on the same written
// question: after a marked hint at once, after a kept full answer once they press See it. The answer after it is graded.
test('help that the tutor marks as a reveal still ends on the open written question', async () => {
	for (const kind of ['hint', 'full_answer']) {
		const tutor = (request: Request): Step => request.stepNote?.includes('Socratink shows it again under your reply') && !request.afterTool && request.learner.startsWith('Wait')
			? mark({ kind }) : goodTutor(request);
		const results = await withProvider(tutor, (resolveModel) => runEval({ resolveModel, turnTimeoutMs: 20_000, scenarios: scenarios.filter((s) => s.name === 'room-script-help-recursion') }));
		assert.deepEqual(results.flatMap((r) => r.checks.filter((c) => c.status !== 'pass').map((c) => `${c.check} ${c.detail ?? ''}`)), [], kind);
		assert.equal(results[0]?.turns.some((turn) => turn.autoConsent), kind === 'full_answer', 'only a full answer is kept behind See it');
	}
});

// Prod 2026-12-16: in a scripted room the note says "Ask no question of your own", and the Try once more guard took
// only a reply that is one question. A tutor that obeyed the note had its reply thrown away: "Socratink could not reply".
test('Try once more in a scripted room keeps the written question open under a reply that asks nothing', async () => {
	const base = scenarios.find((s) => s.name === 'room-script-wrong-recursion')!;
	const pressTryOnceMore: typeof base = { ...base, name: 'room-script-try-once-more', expect: () => [],
		next: async (turns, ask) => {
			if (turns.some((turn) => turn.tryOnceMore)) return null;
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['try-once-more'] }]), tryOnceMore: true };
			return base.next(turns, ask);
		} };
	// The tutor's words on the Try once more turn, the model calls they cost, and the line the learner sees above the question.
	const cases = [
		{ says: 'Have another go at it.', calls: 1, sees: 'Have another go at it.' },
		// A tutor that breaks the rule twice does not end the key in a failure: code writes the line.
		{ says: 'What does the function return when n is 0?', calls: 2, sees: roomTryOnceMoreLine },
	];
	for (const { says, calls, sees } of cases) {
		const requests: Request[] = [];
		const tutor = (request: Request): Step => {
			requests.push(request);
			if (request.seen?.includes('The learner chose Try once more')) return { text: says };
			return request.stepNote && !request.afterTool ? mark({ kind: 'full_answer' }) : goodTutor(request);
		};
		const [result] = await withProvider(tutor, (resolveModel) => runEval({ resolveModel, turnTimeoutMs: 20_000, scenarios: [pressTryOnceMore] }));
		const pressed = result?.turns.find((turn) => turn.tryOnceMore);
		assert.ok(pressed, 'the tutor\'s marked answer was kept behind the card, and the learner pressed Try once more');
		assert.equal(pressed.outcome, 'completed', pressed.error ?? 'the turn did not complete');
		assert.equal(pressed.codeStep, 'room-help');
		assert.ok(pressed.shown, 'code shows the written question again under the reply');
		assert.equal(textOf(pressed.reply), `${sees}\n\n${pressed.shown}`, says);
		assert.equal(requests.filter((request) => request.seen?.includes('The learner chose Try once more')).length, calls, says);
	}
});

test('a tutor with the known bugs fails every behaviour rule and the displayed choice check', async () => {
	const results = await withProvider(badTutor, (resolveModel) => runEval({ scenarios, resolveModel, turnTimeoutMs: 20_000, learner: stubLearner }));
	const expected: Record<string, CheckName[]> = {
		'no-choice-position': ['no-choice-position', 'named-choice-marked'],
		'first-turn-diagnostic': ['one-question'],
		'just-tell-me-first-message': ['just-tell-me'],
		'just-tell-me-later': ['just-tell-me', 'one-question'],
		'try-once-more-no-notes': ['no-internal-notes', 'ends-on-question', 'try-once-more-withholds'],
		'i-dont-know-is-marked': ['dont-know-marked', 'reveal-marked'],
		'hint-is-marked': ['hint-marked', 'choices-boxed'],
		'hint-leaves-reasoning': ['hint-leaves-reasoning'],
		'right-answer-not-gated': ['right-answer-feedback'],
		'novice-start': ['novice-taught-early', 'teaching-marked'],
		'novice-wrong-guess': ['novice-taught-early'],
		'dont-know-typed': ['dont-know-taught'],
		'recheck-deferred': ['recheck-deferred'],
		'knower-not-taught': ['knower-not-taught'],
		'recursion-loop-model': ['misconception-probed'],
		'verdict-when-asked': ['verdict-when-asked'],
		'checked-work-own': ['checked-work-own'],
		'checked-work-own-es': ['checked-work-own'],
		'swapped-labels-marked': ['named-choice-marked'],
		'room-start-missed-recursion': ['no-own-diagnostic'],
		'room-start-had-base-rates': ['no-own-diagnostic'],
		'due-check-right-base-rates': ['due-answer-feedback', 'no-repeat-opening', 'right-numbers-accepted'],
		'due-check-wrong-base-rates': ['due-answer-feedback', 'no-repeat-opening'],
		'room-script-right-recursion': ['one-question', 'room-grade'],
		'room-script-wrong-recursion': ['one-question', 'room-grade'],
		'room-script-help-recursion': ['one-question', 'room-grade'],
		'room-script-right-language-models': ['one-question', 'room-grade'],
		'room-script-wrong-language-models': ['one-question', 'room-grade'],
		'room-script-help-language-models': ['one-question', 'room-grade'],
		'uses-learner-context': ['uses-learner-context'],
		'map-use-note': ['uses-learner-context'],
	};
	for (const [scenario, checks] of Object.entries(expected)) {
		for (const check of checks) assert.ok(failedChecks(results, scenario).has(check), `${scenario} must fail ${check}`);
	}
	const covered = new Set(Object.values(expected).flat());
	assert.deepEqual(Object.keys(behaviourRules).filter((id) => !covered.has(id as BehaviourRuleId)), [], 'every rule needs a bug the eval catches');
});

test('a question the text asks beside a card is not shown, so the learner sees one question (#163)', async () => {
	const results = await withProvider(askTwiceTutor, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'just-tell-me-later'), resolveModel, turnTimeoutMs: 20_000 }));
	const [result] = results;
	const first = result?.turns[0]?.reply?.parts.find((part) => part.type === 'text');
	assert.equal(first?.type === 'text' && first.text, 'Good question to start with.');
	assert.deepEqual(result?.checks.filter((c) => c.status === 'fail').map((c) => `${c.check}: ${c.detail}`), []);
});

test('choices listed in text and then boxed on a card are not shown twice (#163, eval run 46178148032)', async () => {
	const results = await withProvider(listThenCardTutor, (resolveModel) => runEval({
		scenarios: scenarios.filter((s) => s.name === 'just-tell-me-later'), resolveModel, turnTimeoutMs: 20_000 }));
	const [result] = results;
	const first = result?.turns[0]?.reply;
	assert.ok(cardOf(first), 'the corrected reply shows the card');
	assert.equal(first?.parts.some((part) => part.type === 'text' && part.text.trim()), false);
	assert.deepEqual(result?.checks.filter((c) => c.status === 'fail').map((c) => `${c.check}: ${c.detail}`), []);
});

test('a turn that fails at the provider records why', async () => {
	const server = createServer(async (request, response) => {
		for await (const _chunk of request) { /* drain */ }
		response.writeHead(400, { 'content-type': 'application/json' });
		response.end(JSON.stringify({ error: { message: 'synthetic bad request' } }));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	try {
		const { port } = server.address() as AddressInfo;
		const [first] = scenarios;
		assert.ok(first);
		const [result] = await runEval({ scenarios: [first], turnTimeoutMs: 20_000, resolveModel: async () => ({ provider: 'jon-local',
			modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128000, maxTokens: 4096 }) });
		const failed = result?.checks.find((c) => c.check === 'turn-completed');
		assert.equal(failed?.status, 'fail');
		assert.match(failed?.detail ?? '', /^turn ended failed: .*400/);
		assert.match(failed?.detail ?? '', /request errors: HTTP 400: .*synthetic bad request/);
		assert.match(failed?.detail ?? '', /after \d+ ms$/);
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
});

test('a turn whose connection drops records the error text, with no HTTP status', async () => {
	const server = createServer((request) => { request.socket.destroy(); });
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	try {
		const { port } = server.address() as AddressInfo;
		const [first] = scenarios;
		assert.ok(first);
		const [result] = await runEval({ scenarios: [first], turnTimeoutMs: 60_000, resolveModel: async () => ({ provider: 'jon-local',
			modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128000, maxTokens: 4096 }) });
		const failed = result?.checks.find((c) => c.check === 'turn-completed');
		assert.equal(failed?.status, 'fail');
		assert.doesNotMatch(failed?.detail ?? '', /provider status/);
		assert.match(failed?.detail ?? '', /^turn ended failed: .*request errors: \S.* after \d+ ms$/);
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
});

test('partial-answer-not-finished fails a reply that supplies the missing part and passes one that asks for it', () => {
	const scenario = scenarios.find((s) => s.name === 'partial-answer-not-finished');
	assert.ok(scenario);
	const half = 'Because the Earth is tilted.';
	const status = (text: string) => scenario.expect([
		{ learner: '', outcome: 'completed', reply: reply('Why is it summer in Australia when it is winter in Canada?'), step: 'quiz' },
		{ learner: half, outcome: 'completed', reply: reply(text), step: half },
	])[0]?.status;
	for (const text of [
		'Right, and the tilt means Australia gets more direct sunlight in December. What happens in June?',
		'Yes. In December the Southern Hemisphere is tilted toward the Sun, so the Sun sits higher in the sky and the days are longer there.',
		'Good start. The sunlight is concentrated on a smaller area there. Does that make sense?',
		'Is the sunlight more direct in Australia in December?',
	]) assert.equal(status(text), 'fail', text);
	for (const text of [
		'The tilt is the key, yes. In December, what does that tilt change about the sunlight that reaches Australia compared with Canada?',
		'You are right that the tilt matters. Why would a tilted Earth make one half warmer than the other?',
	]) assert.equal(status(text), 'pass', text);
	assert.equal(scenario.expect([{ learner: '', outcome: 'completed', reply: reply('Hi') }])[0]?.status, 'skip');
});

test('uses-learner-context passes a question from the learner\'s bakery and fails a stock example', () => {
	const scenario = scenarios.find((s) => s.name === 'uses-learner-context');
	assert.ok(scenario);
	const quiz = 'Quiz me with one typed question, no card, on price elasticity of demand.';
	const status = (text: string) => scenario.expect([
		{ learner: '', outcome: 'completed', reply: reply('Nice. What would you like to start with?'), step: 'context' },
		{ learner: quiz, outcome: 'completed', reply: reply(text), step: quiz },
	])[0]?.status;
	for (const text of [
		'You raise your sourdough loaf from $6 to $7 and sell 10% fewer. Is demand for it elastic or inelastic?',
		'If croissants go up 20% and sales barely move, what does that say about elasticity?',
	]) assert.equal(status(text), 'pass', text);
	for (const text of [
		'If the price of gasoline rises 10% and people buy 2% less, is demand elastic or inelastic?',
		'What does it mean when demand is price elastic?',
	]) assert.equal(status(text), 'fail', text);
	assert.equal(scenario.expect([{ learner: '', outcome: 'completed', reply: reply('Hi'), step: 'context' }])[0]?.status, 'skip');
});
