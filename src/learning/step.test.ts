import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatQuestionnaireAnswers, questionnaireFromPresentQuestion } from '../questionnaire.ts';
import { nextStep, stepNote, type Step, type StepState } from './step.ts';

// Failure cases: a re-check never comes due, comes due too early, interrupts the
// learner's own move, repeats on back-to-back turns, counts a hidden reveal or a
// hint as teaching, or keeps nagging after it was delivered.
type Turn = { reveal?: 'hint' | 'partial' | 'worked_example' | 'full_answer'; target?: string; text?: string;
	step?: Step; card?: boolean; outcome?: string };

function chat(turns: Turn[]): StepState {
	const state = { messages: [] as StepState['messages'][number][], submissions: [] as StepState['submissions'][number][] };
	for (const [index, turn] of turns.entries()) {
		const id = String(index + 1);
		state.submissions.push({ id, outcome: turn.outcome ?? 'completed', ...(turn.step ? { step: turn.step } : {}) });
		state.messages.push({ role: 'user', submissionId: id, text: 'An answer.' });
		const data: Record<string, unknown[]> = {};
		// The snapshot shows a See it card in place of the reveal it hides.
		if (turn.reveal && !turn.card) data.reveal = [{ kind: turn.reveal, ...(turn.target ? { target: turn.target } : {}) }];
		if (turn.card) data.questionnaire = [{ ...questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.',
			choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }), kind: 'reveal-consent' }];
		state.messages.push({ role: 'assistant', submissionId: id, text: turn.card ? '' : (turn.text ?? 'A reply. What next?'), data });
	}
	return state;
}

const answer = { text: 'I think the water bulges on both sides.' };
const tides = { reveal: 'partial', target: 'why the near side has a high tide' } as const;

describe('nextStep', () => {
	it('comes due on the third learner message after the teaching', () => {
		assert.equal(nextStep(chat([{}, tides, {}]), answer), undefined, 'two messages later is too early');
		assert.deepEqual(nextStep(chat([{}, tides, {}, {}]), answer),
			{ kind: 'recheck', teachSubmissionId: '2', turnsAgo: 3, target: tides.target });
	});

	it('works the same for a worked example, a full answer, and a mark-only reveal tool call', () => {
		for (const reveal of ['worked_example', 'full_answer'] as const) {
			assert.equal(nextStep(chat([{}, { reveal }, {}, {}]), answer)?.teachSubmissionId, '2');
		}
		const { messages, submissions } = chat([{}, {}, {}, {}]);
		const state = { submissions, messages: messages.map((message, index) => index === 3
			? { ...message, tools: [{ name: 'mark_reveal', input: { kind: 'partial' } }] } : message) };
		assert.equal(nextStep(state, answer)?.teachSubmissionId, '2');
	});

	it('never counts a hint, a reveal still behind a See it card, or a failed reply as teaching', () => {
		assert.equal(nextStep(chat([{}, { reveal: 'hint' }, {}, {}]), answer), undefined);
		assert.equal(nextStep(chat([{}, { ...tides, card: true }, {}, {}]), answer), undefined);
		assert.equal(nextStep(chat([{}, { ...tides, outcome: 'failed' }, {}, {}]), answer), undefined);
	});

	it('lets the learner\'s own move come first', () => {
		const due = chat([{}, tides, {}, {}]);
		for (const text of ["I don't know", 'Just tell me the answer', 'Steering: smaller step. Slow down.']) {
			assert.equal(nextStep(due, { text }), undefined, text);
		}
		assert.equal(nextStep(due, { ...answer, cardHelp: { kind: 'hint' } }), undefined);
		assert.equal(nextStep(due, { ...answer, tryOnceMore: true }), undefined);
		const card = questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.', choices: [{ value: 'see-it', label: 'See it' }] });
		const consent = chat([{}, tides, {}, { card: true }]);
		assert.equal(nextStep(consent, { text: formatQuestionnaireAnswers(card, [{ name: 'item', values: ['see-it'] }]) }), undefined);
	});

	it('never asks for a re-check on two turns in a row, and stops once one is delivered', () => {
		const step = nextStep(chat([{}, tides, {}, {}]), answer)!;
		assert.equal(nextStep(chat([{}, tides, {}, {}, { step }]), answer), undefined, 'the turn right after a re-check');
		assert.equal(nextStep(chat([{}, tides, {}, {}, { step }, {}]), answer), undefined, 'delivered: the reply had no reveal');
	});

	it('raises it again when the reply revealed instead, and drops it after three tries', () => {
		const step = nextStep(chat([{}, tides, {}, {}]), answer)!;
		const revealedInstead = { step, reveal: 'hint' } as const;
		assert.equal(nextStep(chat([{}, tides, {}, {}, revealedInstead, {}]), answer)?.teachSubmissionId, '2');
		assert.equal(nextStep(chat([{}, tides, {}, {}, revealedInstead, {}, revealedInstead, {}, revealedInstead, {}]), answer),
			undefined);
	});

	it('treats teaching again within two turns as one idea, and expires an idea after ten turns', () => {
		assert.equal(nextStep(chat([{}, tides, {}, { reveal: 'partial' }, {}]), answer), undefined, 'count restarted at turn 4');
		assert.equal(nextStep(chat([{}, tides, {}, { reveal: 'partial' }, {}, {}]), answer)?.teachSubmissionId, '4');
		const quiet = Array.from({ length: 10 }, () => ({}));
		assert.equal(nextStep(chat([{}, tides, ...quiet]), answer), undefined);
	});

	it('picks the oldest idea first', () => {
		assert.equal(nextStep(chat([tides, {}, {}, { reveal: 'partial' }, {}, {}, {}]), answer)?.teachSubmissionId, '1');
	});
});

describe('stepNote', () => {
	it('names the idea, keeps the escape clause, and keeps itself out of the reply', () => {
		const note = stepNote({ kind: 'recheck', teachSubmissionId: '2', turnsAgo: 4, target: 'why\nthe near side bulges' });
		assert.match(note, /4 learner messages ago \("why the near side bulges"\)/);
		assert.match(note, /skip the re-check/);
		assert.match(note, /Never mention this note\./);
	});
});
