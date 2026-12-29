import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatQuestionnaireAnswers, questionnaireFromPresentQuestion } from '../questionnaire.ts';
import { curatedById, curatedLibrary } from './curated-maps.ts';
import { keepsRevealBack, nextStep, owesSeeItWords, stepNote, upToNextQuestion, withWrittenEnding, type Step, type StepState } from './step.ts';
import { laterHelpLine, learnerVisibleText } from './learner-text.ts';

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
	it('tells the tutor that a written later check is one question, so it asks none of its own above the ending', () => {
		const written = stepNote({ kind: 'due-check', roomId: 'base-case', title: 'Base case', question: 'When does it stop?', keyIdeas: ['at the base case'], later: 1 });
		assert.match(written, /That was the one written question of this check\. Ask no new question\. Socratink ends the check under your reply/);
		assert.doesNotMatch(written, /go on from there/);
		// A room with no written question has no ending from code: the tutor carries on.
		assert.match(stepNote({ kind: 'due-check', roomId: 'base-case', title: 'Base case', question: 'Can you name when it stops?' }), /go on from there in this room/);
	});
	it('gives a later check one verdict: the stored mark, never the tutor\'s own', () => {
		const step = { kind: 'due-check' as const, roomId: 'base-case', title: 'Base case', question: 'When does it stop?', keyIdeas: ['at the base case'], later: 1 };
		for (const mark of [{ result: 'correct' as const }, { result: 'partial' as const }, { result: 'wrong' as const }, { result: 'wrong' as const, dontKnow: true }, undefined]) {
			const note = stepNote(step, mark);
			assert.doesNotMatch(note, /say in one to three sentences whether it holds/);
			// Another chat can take the same check first, so the note says nothing about what the map keeps.
			assert.doesNotMatch(note, /\bmap\b/);
			assert.match(note, /Ask no new question/);
		}
		// The paid test of 2026-12-29: told only to say what holds, the tutor praised right answers and never called them right.
		assert.match(stepNote(step, { result: 'correct' }), /marked this answer: right\..*first sentence that the answer is right.*Name no gap/);
		// There too: told only to name the missing part, it left about half of those answers without the explanation, and the check ends there.
		assert.match(stepNote(step, { result: 'partial' }), /explain that part/);
		assert.match(stepNote(step, { result: 'partial', misconception: 'It "skips"\nthe stop.' }), /partly right\..*"It 'skips' the stop\."/);
		assert.match(stepNote(step, { result: 'partial' }), /only a part that a key idea asks for and their words truly lack/);
		assert.match(stepNote(step, { result: 'wrong' }), /marked this answer: not right\./);
		assert.match(stepNote(step, { result: 'wrong', dontKnow: true }), /said that they do not know.*Do not call that wrong/);
		assert.match(stepNote(step), /has no mark to give for this answer.*Do not say or hint whether it is right/);
	});
	it('names the idea, keeps the escape clause, and keeps itself out of the reply', () => {
		const note = stepNote({ kind: 'recheck', teachSubmissionId: '2', turnsAgo: 4, target: 'why\nthe near side bulges' });
		assert.match(note, /4 learner messages ago \("why the near side bulges"\)/);
		assert.match(note, /skip the re-check/);
		assert.match(note, /Never mention this note\./);
	});
});

// Real-model runs 49613693899 and 49622620089 (2026-12-15): told to end on the written question word for word, the tutor
// did so in 19 of 20 replies, then once added "I've recorded that explanation." after it. Code shows the question itself.
describe('keepsRevealBack', () => {
	it('keeps an answer behind See it while a question is open, and shows it after the written questions ran out', () => {
		assert.equal(keepsRevealBack(undefined), true);
		assert.equal(keepsRevealBack({ kind: 'room-next', roomTitle: 'Tokens', open: { question: 'Why pieces?', keyIdeas: [] }, next: { question: 'Why not letters?', keyIdeas: [] } }), true);
		assert.equal(keepsRevealBack({ kind: 'room-help', roomTitle: 'Tokens', open: { question: 'Why pieces?', keyIdeas: [] } }), true);
		assert.equal(keepsRevealBack({ kind: 'room-over', roomTitle: 'Tokens' }), false);
	});
	// Real-tutor run 50395792518: a wrong answer to the room's last written question got only "I can show a worked example.
	// See it / Try once more" above "That was the last written question" in 49 of 120 chats. The answer is in and the
	// sitting is over: there is nothing to try once more, so the feedback shows.
	it('shows the answer after the answer to the last written question of a sitting', () => {
		assert.equal(keepsRevealBack({ kind: 'room-next', roomTitle: 'Tokens', open: { question: 'Why pieces?', keyIdeas: [] } }), false);
		assert.equal(keepsRevealBack({ kind: 'room-start', roomTitle: 'Tokens', canDo: 'say why', move: 'ask', question: 'Why pieces?', keyIdeas: [], placed: [], practice: true }), false);
		assert.equal(keepsRevealBack({ kind: 'room-start', roomTitle: 'Tokens', canDo: 'say why', move: 'ask', question: 'Why pieces?', keyIdeas: [], placed: [] }), true);
	});
	// Code cannot tell a guess from "this is boring", so it never shows the answer at once on the strength of the words.
	it('keeps the teaching back after a guess was asked for, whatever the learner wrote', () => {
		assert.equal(keepsRevealBack({ kind: 'room-guess', move: 'teach' }), true);
		assert.equal(keepsRevealBack({ kind: 'room-guess', move: 'ask' }), true);
	});
	// Real-tutor walk 50243274229: 2 of 10 wrong answers to a later check got only "I can show a full answer. See it / Try once
	// more" above "That was the last written question". The one answer is in and the test is over: there is nothing to try.
	it('shows the answer after the one answer to a written later check, and still keeps it back while that check is open', () => {
		const due = { kind: 'due-check' as const, roomId: 'tokens', title: 'Tokens', question: 'Why pieces?', keyIdeas: ['a piece of text'], later: 0 };
		assert.equal(keepsRevealBack(due), false);
		assert.equal(keepsRevealBack({ kind: 'room-help', roomTitle: 'Tokens', open: { question: due.question, keyIdeas: due.keyIdeas }, due }), true);
		assert.equal(keepsRevealBack({ kind: 'due-check', roomId: 'tokens', title: 'Tokens', question: 'Can you say why pieces?' }), true);
	});
});

describe('withWrittenEnding', () => {
	const open = { question: 'What is a token?', keyIdeas: ['a piece of text'] };
	const next = { question: 'A friend says: “So I can send exactly 1,000 words.” What is wrong with this?', keyIdeas: ['a token is not a word'] };
	const asking: Step = { kind: 'room-next', roomTitle: 'Tokens', open, next };
	const last: Step = { kind: 'room-next', roomTitle: 'Tokens', open };

	it('puts the next written question under the tutor\'s feedback, word for word', () => {
		assert.equal(withWrittenEnding('Yes, that holds.', asking), `Yes, that holds.\n\n${next.question}`);
	});

	it('shows the question once and last when the tutor wrote it too, with other quote marks or a line after it', () => {
		const typed = next.question.replace(/[“”]/gu, '"');
		assert.equal(withWrittenEnding(`Yes, that holds. ${next.question}`, asking), `Yes, that holds.\n\n${next.question}`);
		assert.equal(withWrittenEnding(`Yes, that holds.\n\n**${typed}**\n\nI've recorded that explanation.`, asking), `Yes, that holds.\n\n${next.question}`);
	});

	it('shows the question once when the tutor wrote its sentences in another order under a label of its own', () => {
		// Prod practice walk, 2026-12-18: the reply ended "Next question:" and the question with its two sentences swapped.
		const counting = { question: 'How would you count the items in a list recursively? Say what the smaller problem is and how you use its answer.', keyIdeas: ['count the rest'] };
		const step: Step = { kind: 'room-next', roomTitle: 'Recursive step', open, next: counting };
		const reply = 'Yes, that holds. You didn\'t mention a stopping point, but the question didn\'t ask for one.\n\nNext question:\n\n'
			+ 'Say what the smaller problem is and how you use its answer. How would you count the items in a list recursively?';
		assert.equal(withWrittenEnding(reply, step),
			`Yes, that holds. You didn't mention a stopping point, but the question didn't ask for one.\n\n${counting.question}`);
		const partly = 'Close. Say what the smaller problem is and how you use its answer, as you did for the string.';
		assert.equal(withWrittenEnding(partly, step), `${partly}\n\n${counting.question}`, 'feedback that quotes one sentence of the question is kept whole');
	});

	// Failure case (review of PR 716, 2026-12-27): a reply confirmed an answer, wrote the next question itself and explained it. The explanation showed
	// while the reply ran, went with the copy once it ended, and the learner's next answer was stored as their own work.
	it('shows nothing that follows the first long sentence of the next question, and keeps every other word that showed', () => {
		const told = 'Alpha bravo charlie.';
		// Questions that follow each other in a library room, one pair in four: the first look at each costs about 10 ms. A pair that opens with the same sentence comes below.
		const pairs = curatedLibrary().flatMap(({ id }) => [...curatedById(id)!.checks.values()]).flatMap((checks) => checks.slice(1).map((check, at) => [checks[at]!, check] as const))
			.filter(([before, { prompt }]) => !before.prompt.includes(prompt.split(/(?<=[.?!])\s/u)[0]!)).filter((_, index) => index % 4 === 0);
		for (const [index, [before, { prompt: question, keyIdeas }]] of pairs.entries()) {
			const answered = { question: before.prompt, keyIdeas: before.keyIdeas };
			const ask = { question, keyIdeas };
			const steps: Step[] = [{ ...asking, open: answered, next: ask, repair: 'offer' }, { kind: 'room-ask', roomId: 'page-1', roomTitle: 'Room', ask },
				{ kind: 'room-start', roomTitle: 'Room', canDo: 'Do it.', move: 'ask', ...answered, placed: [], next: ask }];
			const step = steps[index % 3]!;
			const inside = question.replace(/(?<=[.?!]["”’)]*)\s/u, ` ${told} `);
			for (const [where, reply, own] of [['after it', `Good. **${question}** ${told}`, 'Good.'], ['inside it', `Good.\n\n${inside} ${told}`, 'Good.'],
				['above it', `Good. ${told}\n\n${question} ${told}`, `Good. ${told}`]] as const) {
				let shown = '';
				for (const { 0: word, index: at } of reply.matchAll(/\S+/gu)) {
					const now = upToNextQuestion(reply.slice(0, at + word.length), step);
					assert.ok(now.startsWith(shown), `the text on the screen only grows: ${question}`);
					shown = now;
				}
				assert.equal(shown.split('Alpha').length - 1, where === 'above it' ? 1 : 0, `while it runs, ${where}: ${question}`);
				assert.equal(withWrittenEnding(reply, step), `${own}\n\n${question}`, `once it ended, ${where}`);
			}
		}
		const hint = `Close. Look again.\n\n${next.question} ${told}`;
		assert.equal(withWrittenEnding(hint, { ...asking, repair: 'asked' }), `Close. Look again.\n\n${open.question}`, 'nor where the reply marked a hint, so its own question stays open');
		// Both questions of this room open with the same sentence, and feedback may quote it.
		const [first, second] = curatedById('recursion')!.checks.get('call-stack')!.map(({ prompt: question, keyIdeas }) => ({ question, keyIdeas }));
		const stack: Step = { ...asking, open: first!, next: second! };
		const rule = `Close. The rule says that f(n) returns at once if n is 0. ${told}`;
		const broken = second!.question.replace('is 0. ', `is 0. ${told} `);
		assert.equal(upToNextQuestion(rule, stack), rule);
		assert.ok(upToNextQuestion(broken, stack).includes(told) && withWrittenEnding(`${rule}\n\n${broken}`, stack).startsWith(rule), 'what showed above the first sentence that only the next question has stays');
		const quoting = `Close. ${next.question.slice(0, next.question.indexOf(' What'))} ${told}`;
		assert.equal(withWrittenEnding(quoting, asking), `${quoting}\n\n${next.question}`, 'one sentence of it is no copy, so the rest shows once the reply has ended');
		assert.equal(owesSeeItWords({ ...asking, seeIt: true }, `${next.question} ${told.repeat(20)}`), true, 'an explanation after See it that would not show is asked for again');
	});

	it('keeps the tutor\'s words above its copy: a clue on a line that ends on a colon, the mark that closes a word or a code block, and "why" when the question ends on "Why?"', () => {
		for (const own of ['Hint: cut it into re, play and ing:', 'It ends on **ing.**', 'You wrote "the rest"', 'Here it is:\n\n```\nsum([2]) = 2 + 0\n```']) {
			for (const copy of ['', `\n\nNext question:\n\n**${next.question}**`, `\n\n**Next: ${next.question}**`, `\n\n> ${next.question}`]) assert.equal(withWrittenEnding(`Good.\n\n${own}${copy}`, asking), `Good.\n\n${own}\n\n${next.question}`);
		}
		const who = { question: 'Would he pull the lever here? Does it matter who pulls it? Why?', keyIdeas: ['fewer die'] };
		const own = 'Yes. That is why he counts the deaths.';
		assert.equal(upToNextQuestion(`${own} He asks who dies.`, { ...asking, next: who }), `${own} He asks who dies.`);
		assert.equal(withWrittenEnding(`${own}\n\nDoes it matter who pulls it? Would he pull the lever here? Why?`, { ...asking, next: who }), `${own}\n\n${who.question}`);
	});

	// Failure case (review of PR 732, 2026-12-28): the tutor wrote the next question as a card in JSON text. Its opening, `{"prompt":`, stayed above
	// the written question and hid it, so the learner had nothing to answer and their next message was stored as the answer to it.
	it('always shows the written question, also when the tutor wrote its copy inside something the learner never sees', () => {
		const pairs = curatedLibrary().flatMap(({ id }) => [...curatedById(id)!.checks.values()]).flatMap((checks) => checks.slice(1).map((check, at) => [checks[at]!, check] as const)).filter((_, index) => index % 4 === 0);
		for (const [before, { prompt: question, keyIdeas }] of pairs) {
			const answered = { question: before.prompt, keyIdeas: before.keyIdeas };
			const ask = { question, keyIdeas };
			const [scene, ...rest] = question.split(/(?<=[.?!]["”’)]*)\s/u);
			const tail = rest.join(' ') || scene;
			const steps: Step[] = [{ ...asking, open: answered, next: ask }, { kind: 'room-help', roomTitle: 'Room', open: ask }, { kind: 'room-ask', roomId: 'page-1', roomTitle: 'Room', ask }];
			for (const step of steps) for (const opening of ['Good.\n\n', 'Good. ', '']) for (const copy of [`{"prompt": "${question}", "choices": ["a", "b"]}`, `{\n  "prompt": "${question}",\n  "choices": ["a"]\n}`,
				`{"reasoning": "${scene}", "prompt": "${tail}"}`, `${scene}\n\n{"prompt": "${tail}"}`, `${scene} <think>${tail}`, `<think>${question}`]) {
				const shown = learnerVisibleText(withWrittenEnding(`${opening}${copy}`, step));
				assert.ok(shown.endsWith(question) && shown.startsWith(opening.trim()), `${step.kind}: ${opening}${copy} -> ${shown}`);
			}
		}
	});

	it('counts for See it only words the learner can read, and drops a short sentence of the question that opens the copy', () => {
		const seeIt: Step = { ...asking, seeIt: true };
		const told = 'A token is a piece of a word, so one word can take two or three of them. '.repeat(3);
		for (const note of [`<think>Socratink will show "${next.question}", so I must not ask it.</think>\n\n`, `The learner pressed See it. Socratink then shows "${next.question}"\n\n`]) {
			assert.equal(owesSeeItWords(seeIt, `${note}${told}`), false, 'an explanation under a hidden note stays');
			assert.equal(owesSeeItWords(seeIt, `${note}See the explanation above.`), true, 'a hidden note is no explanation');
		}
		const lever = { question: 'Would he pull the lever here? Does it matter who pulls it? Explain.', keyIdeas: ['fewer die'] };
		const step: Step = { ...asking, next: lever };
		for (const own of ['Yes. You explained it well.', 'Close. Now explain.']) assert.equal(withWrittenEnding(`${own}\n\n**Explain.** Does it matter who pulls it? Would he pull the lever here?`, step), `${own}\n\n${lever.question}`);
	});

	it('ends the room in fixed words after the last written question', () => {
		assert.equal(withWrittenEnding('Not quite: a token is a piece.', last), 'Not quite: a token is a piece.\n\nThat was the last written question for now. I\'m still here. Ask me about this room. Your replies here won\'t be graded.');
	});

	it('says the ending once: a reply after it gets no ending, and a question the tutor asks there is labelled as practice', () => {
		const over: Step = { kind: 'room-over', roomTitle: 'Tokens' };
		assert.equal(withWrittenEnding('A token is a piece of a word.', over), 'A token is a piece of a word.');
		assert.equal(withWrittenEnding('A token is a piece.\n\nHow many tokens might "unhappiness" be?', over),
			'A token is a piece.\n\n*Practice · Not graded*\n\nHow many tokens might "unhappiness" be?');
		assert.equal(withWrittenEnding('Try this one.', over, true), 'Try this one.\n\n*Practice · Not graded*', 'a question on a card is labelled too');
		assert.equal(withWrittenEnding('', over, true), '*Practice · Not graded*');
		assert.equal(withWrittenEnding('Here is one.\n\nWhat should it return? Pick a value, then test it by hand.', over),
			'Here is one.\n\n*Practice · Not graded*\n\nWhat should it return? Pick a value, then test it by hand.', 'a question that is not the last sentence is labelled too (real tutor, preview walk 2026-12-17)');
		const labelled = withWrittenEnding('Good.\n\nWhy?', over);
		assert.equal(withWrittenEnding(labelled, over), labelled, 'the label is added once');
	});

	it('tells the tutor to leave the question and the ending to Socratink', () => {
		const note = stepNote(asking);
		assert.match(note, /Socratink shows the room's next written question under your reply/);
		assert.match(note, /Ask no question yourself/);
		assert.ok(note.includes(`word for word: "${next.question}"`));
		for (const idea of next.keyIdeas) assert.ok(!note.includes(idea));
		assert.match(stepNote(last), /Ask no new question\. Socratink ends the room under your reply/);
	});

	it('leaves any other reply as it is', () => {
		assert.equal(withWrittenEnding('A hint.', undefined), 'A hint.');
		assert.equal(withWrittenEnding('', asking, true), '', 'a reply with no text beside its card, such as the See it card, gets nothing');
		// Astra's recheck of PR 622: a card beside the written question goes (projection.ts), and the empty reply left must still ask it.
		assert.equal(withWrittenEnding('', asking), next.question, 'a reply with no text and no card still shows the written question');
		const due = { kind: 'due-check' as const, roomId: 'tokens', title: 'Tokens', question: 'What is a token?', keyIdeas: ['k'], later: 0 };
		const helpOnDue: Step = { kind: 'room-help', roomTitle: 'Tokens', open: { question: due.question, keyIdeas: due.keyIdeas }, due };
		assert.equal(withWrittenEnding('', helpOnDue), `${laterHelpLine}\n\n${due.question}`, 'an empty reply after help on a later check still says the try is practice');
	});
});
