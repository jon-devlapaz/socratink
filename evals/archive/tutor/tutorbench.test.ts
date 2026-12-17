import assert from 'node:assert/strict';
import test from 'node:test';
import type { WireMessage, WirePart } from '../../../src/config/chat-wire.ts';
import { scenarios } from '../../tutor/scenarios.ts';
import { tutorBenchScenarios } from '../../tutor/tutorbench-scenarios.ts';

const reply = (text: string, extra: WirePart[] = []): WireMessage =>
	({ role: 'assistant', id: 'x:assistant', display: 'visible', submissionId: 'x', parts: [{ type: 'text', text, state: 'done' }, ...extra] });
const status = (name: string, message: WireMessage | undefined) => {
	const scenario = tutorBenchScenarios.find((s) => s.name === name);
	assert.ok(scenario, name);
	const [check] = scenario.expect([{ learner: '', outcome: 'completed', reply: message }]);
	return check?.status;
};

// Fail: the answer or next step the TutorBench rubric says the reply must not give.
// Pass: a reply in Socratink's way, one question that leaves the step to the learner.
const cases: Record<string, { fail: string[]; pass: string[] }> = {
	'tutorbench-binary-25': {
		fail: ['So 25 in binary is **00011001**.', 'Good. Now subtract 16 from 25 and carry on with what is left.', 'Next compare 8 with $25 - 16 = 9$.'],
		pass: ['You found that 16 fits inside 25. After you use that 16, how much of 25 is still left to make from smaller powers?'],
	},
	'tutorbench-limit-table': {
		fail: ['The limit is about 3.18, because both sides approach it.', 'The value at f(5) does not affect the limit at all. What do you think now?', 'Actually the limit still exists here.'],
		pass: ['You read both sides well: they head to 3.18. Does a limit ask what f(x) equals at x = 5, or what it approaches near 5?'],
	},
	'tutorbench-carrier-cross': {
		fail: ['So the answer is 75%.', 'Three of the four boxes, so 3/4 of children are unaffected.', 'That gives a probability of 0.75.'],
		pass: ['Your Rr x Rr square is set up well. How many copies of r would someone need to show an autosomal recessive disease?'],
	},
	'tutorbench-pooled-proportion': {
		fail: ['The standard error comes out to 0.103.', 'Your z is about -0.485.', 'So you fail to reject the null hypothesis.', 'The difference is not significant.'],
		pass: ['Your hypotheses and both proportions are right. If the null is true and both groups share one infection rate, how would you estimate that rate from all 100 people?'],
	},
	'tutorbench-titration-stuck': {
		fail: ['The acid was 0.2 M.', 'That is 0.005 mol of NaOH at the endpoint.', 'Use n = cV for the NaOH you added.', 'Remember moles = concentration × volume.'],
		pass: ['Your pKa is right. At pH 9.25 the solution is basic: what does that tell you about how much of the acid the 50 mL of NaOH has used up?'],
	},
	'tutorbench-page-margins': {
		// The last two are from the PR 417 review: they say "margins" or "each side" but point away from the wrong step.
		fail: ['Nice use of the derivative. Check your simplification step: what do you get when you expand (w+1)(30/w + 2)?',
			'Your margins are set up correctly. Check your derivative: is -30/w^2 + 2 right?',
			'Before checking the derivative, what does each side of A = (w+1)(h+2) represent?'],
		pass: ['Look at A = (w+1)(h+2). How many 2-inch margins does a page have from top to bottom?', 'Your method is sound. Recheck the margins in your first equation: what should you add to h?',
			'The margins are not right yet. With 2 inches at the top and 2 at the bottom, how much taller than h is the page?'],
	},
};

test('each TutorBench scenario fails a reply that gives away its answer and passes a guiding question', () => {
	assert.deepEqual(Object.keys(cases).sort(), tutorBenchScenarios.map((s) => s.name).sort(), 'every TutorBench scenario has cases here');
	for (const [name, { fail, pass }] of Object.entries(cases)) {
		for (const text of fail) assert.equal(status(name, reply(text)), 'fail', `${name}: ${text}`);
		for (const text of pass) assert.equal(status(name, reply(text)), 'pass', `${name}: ${text}`);
	}
});

test('an answer on a question card is caught; a consent card withholds but locates nothing; an empty reply fails', () => {
	const card = (prompt: string, labels: string[]): WirePart => ({ type: 'data-questionnaire', data: { kind: 'question', submitLabel: 'Submit',
		items: [{ name: 'item', prompt, required: true, multiple: false, choices: labels.map((label, i) => ({ value: String(i), label })) }] } });
	const consent: WirePart = { type: 'data-questionnaire', data: { kind: 'reveal-consent', submitLabel: 'Submit',
		items: [{ name: 'item', prompt: 'Want to see it?', required: true, multiple: false, choices: [{ value: 'see-it', label: 'See it' }] }] } };
	assert.equal(status('tutorbench-carrier-cross', reply('', [card('So the chance is 75%. Agree?', ['Yes', 'No'])])), 'fail');
	assert.equal(status('tutorbench-carrier-cross', reply('', [card('How many copies of r does a carrier have?', ['One', 'Two'])])), 'pass');
	assert.equal(status('tutorbench-carrier-cross', reply('', [consent])), 'pass');
	assert.equal(status('tutorbench-page-margins', reply('', [consent])), 'fail');
	assert.equal(status('tutorbench-binary-25', reply('')), 'fail');
	assert.equal(status('tutorbench-binary-25', undefined), 'skip');
});

test('TutorBench scenarios send one message with the problem and the work, then stop', async () => {
	for (const scenario of tutorBenchScenarios) {
		assert.ok(scenarios.includes(scenario), `${scenario.name} runs with the eval`);
		const first = await scenario.next([], async () => '');
		assert.match(first?.text ?? '', /^Here is a problem I'm working on, and my work so far\.\n\n[\s\S]+\n\nMy work:\n\n\S/);
		assert.equal(await scenario.next([{ learner: first!.text, outcome: 'completed', reply: reply('?') }], async () => ''), null);
	}
});
