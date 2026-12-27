import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatQuestionnaireAnswers, questionnaireFromPresentQuestion } from '../questionnaire.ts';
import { keepsRevealBack, nextStep, stepNote, withoutWordsAfterQuestion, withWrittenEnding, writtenEnding, type Step, type StepState } from './step.ts';
import { curatedById, curatedLibrary } from './curated-maps.ts';
import { laterHelpLine } from './learner-text.ts';
import { sawHelp } from './seen-help.ts';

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

	// Failure case (review of PR 716, 2026-12-27): a reply confirmed a right answer, wrote the next question itself and then gave
	// its answer in 70 words. They showed while the reply ran and went when it ended, so the grade of the next answer, which
	// reads the finished reply, stored it as the learner's own work.
	it('shows nothing after the tutor\'s own copy of the question while the reply runs, as when it has ended', () => {
		const reply = `Yes, that holds.\n\n**${next.question}**\n\nA token is a piece of a word, so one word can take two or three of them.`;
		const pieces = reply.split(/(?<=\s)/u);
		for (let sent = 0; sent <= pieces.length; sent += 1) {
			const running = pieces.slice(0, sent).join('');
			const shown = withoutWordsAfterQuestion(running, asking);
			assert.ok(running.startsWith(shown), 'a running reply only loses its end, so nothing on the screen moves');
			assert.ok(!shown.includes('piece'), `after ${sent} pieces`);
		}
		assert.equal(withoutWordsAfterQuestion(reply, asking), `Yes, that holds.\n\n**${next.question}**`, 'the copy shows whole, with the marks that close it');
		assert.equal(withoutWordsAfterQuestion('A token is a piece.\n\nWhat is a token? It is a piece.', { kind: 'room-over', roomTitle: 'Tokens' }), 'A token is a piece.\n\nWhat is a token? It is a piece.', 'a reply that code ends on no question keeps all its words');
		assert.equal(withWrittenEnding(reply, asking), `Yes, that holds.\n\n${next.question}`);
	});

	it('keeps in the finished reply every word of the tutor\'s own that showed while it ran, wherever its copy of the question stands', () => {
		const counting = { question: 'How would you count the items in a list recursively? Say what the smaller problem is and how you use its answer.', keyIdeas: ['count the rest'] };
		const [how, say] = ['How would you count the items in a list recursively?', 'Say what the smaller problem is and how you use its answer.'];
		const step: Step = { kind: 'room-next', roomTitle: 'Recursive step', open, next: counting };
		// A first answer: its reply may mark a hint, and then code shows its own question again (withRepairAsked).
		const first: Step = { ...step, repair: 'offer' };
		const told = 'alpha bravo charlie delta echo';
		const shapes: [where: string, reply: string, running: Step, ended?: Step][] = [
			['after the copy', `Good. ${counting.question} ${told}`, step],
			['between its sentences', `Good. ${how} ${told}. ${say} And more.`, step],
			['between its sentences, the other way round', `Good.\n\nNext question:\n\n${say} ${told}. ${how}`, step],
			['before the copy', `Good. ${told}\n\nNext question:\n\n${counting.question}`, step],
			['beside one sentence of it', `Close. ${say} ${told}`, step],
			['after a copy of the question just answered, when the reply marks a hint', `Close. ${open.question} ${told}`, first, { ...first, repair: 'asked' }],
			['after a copy of the question just answered, when it marks none', `Close. ${open.question} ${told}`, first],
		];
		for (const [where, reply, running, ended = running] of shapes) {
			const finished = withWrittenEnding(reply, ended);
			const pieces = reply.split(/(?<=\s)/u);
			for (let sent = 0; sent <= pieces.length; sent += 1) {
				const shown = withoutWordsAfterQuestion(pieces.slice(0, sent).join(''), running);
				for (const word of told.split(' ')) assert.ok(!shown.includes(word) || finished.includes(word), `${where}: "${word}" showed after ${sent} pieces and is not in the finished reply`);
			}
		}
		assert.equal(withWrittenEnding(`Good. ${how} ${told}. ${say} And more.`, step), `Good.\n\n${told}.\n\n${counting.question}`, 'words between the sentences stay, above the question');
		assert.equal(withWrittenEnding(`Good. ${counting.question} ${told}`, step), `Good.\n\n${counting.question}`, 'words after the copy go, as before');
	});

	// Four wrong versions of the cut passed every test above (review of PR 722, 2026-12-27): one cut only after a copy in one
	// piece, so the fault was back for a copy in pieces; two knew only some kinds of step; one stopped after a copy of the
	// answered question on every try.
	it('cuts a running reply after its copy of the written words in every step that code ends, and after a copy in pieces', () => {
		const counting = { question: 'How would you count the items in a list recursively? Say what the smaller problem is and how you use its answer.', keyIdeas: ['count the rest'] };
		const [how, say] = ['How would you count the items in a list recursively?', 'Say what the smaller problem is and how you use its answer.'];
		const later = { kind: 'room-next' as const, roomTitle: 'Recursive step', open, next: counting };
		const steps: [when: string, step: Step][] = [
			['the first answer in a room', { kind: 'room-start', roomTitle: 'Recursive step', canDo: 'Count a list.', move: 'ask', question: open.question, keyIdeas: open.keyIdeas, placed: [], next: counting }],
			['a later answer', later],
			['an answer still owed after help', { kind: 'room-help', roomTitle: 'Recursive step', open: counting }],
			['a room from the learner\'s own page', { kind: 'room-ask', roomId: 'page-1', roomTitle: 'Recursive step', ask: counting }],
			['a later check', { kind: 'due-check', roomId: 'recursive-step', title: 'Recursive step', question: counting.question, keyIdeas: counting.keyIdeas }],
			['the last written question of a sitting', last],
		];
		for (const [when, step] of steps) {
			const ending = writtenEnding(step);
			assert.ok(ending, when);
			assert.equal(withoutWordsAfterQuestion(`Good. ${ending} alpha bravo`, step), `Good. ${ending}`, when);
		}
		assert.equal(withoutWordsAfterQuestion(`Good.\n\nNext question:\n\n${say} ${how} alpha bravo`, later), `Good.\n\nNext question:\n\n${say} ${how}`, 'its sentences the other way round');
		assert.equal(withoutWordsAfterQuestion(`Good. ${how} Alpha. ${say} Bravo.`, later), `Good. ${how} Alpha. ${say}`, 'words between its sentences show, words after them do not');
		assert.equal(withoutWordsAfterQuestion(`Good. ${say} ${how} Alpha. ${say}`, later), `Good. ${say} ${how}`, 'a sentence said again after the copy opens nothing');
		// Only a first answer's reply may yet show the answered question again (withRepairAsked), so only that reply stops after a copy of it.
		const quoted = `Close. ${open.question} alpha bravo`;
		assert.equal(withoutWordsAfterQuestion(quoted, { ...later, repair: 'offer' }), `Close. ${open.question}`);
		assert.equal(withoutWordsAfterQuestion(`Good. ${counting.question} alpha bravo`, { ...later, repair: 'offer' }), `Good. ${counting.question}`, 'and after a copy of the next question, as any reply does');
		assert.equal(withoutWordsAfterQuestion(quoted, later), quoted, 'a try with no repair on offer');
		assert.equal(withoutWordsAfterQuestion(quoted, { ...later, repair: 'used' }), quoted, 'the try after a repair');
	});

	// Both reviews of PR 722, 2026-12-27: a short sentence of the question was found in the feedback before the copy, "Explain." inside
	// "explained", so the feedback went from that word on, or stayed cut in two. The tutor is told to put an instruction before its
	// question (chat-policy.ts), so a copy of a question that ends on one may well stand in another order.
	it('takes for a piece of the tutor\'s copy only what stands as a sentence of its own, so the feedback stays whole', () => {
		for (const [feedback, scene, asks, short] of [
			['You explained why the folder with no folders inside ends the search.', 'A function counts down from n to 0. Someone calls it with −3 and each call subtracts 1.', 'Does the base case protect it?', 'Explain.'],
			['Yes, 1 in 5 is right, and you show your reasoning step by step.', 'An employee tests positive.', 'Should they be dismissed on this result alone?', 'Show your reasoning.'],
			['Yes. That is why the outcome counts.', 'Pulling a lever kills one person instead of five. Why would someone who judges by consequences favour this?', 'Does it matter who pulls the lever?', 'Why?'],
			['Yes. You said what happens, and why it stops there.', 'A function calls itself with n − 2 and stops when n == 0.', 'It is called with 5.', 'What happens, and why?'],
		] as const) {
			const written = { question: `${scene} ${asks} ${short}`, keyIdeas: ['the key'] };
			const step: Step = { kind: 'room-next', roomTitle: 'Room', open, next: written };
			for (const copy of [`${scene} ${short} ${asks}`, `${short} ${scene} ${asks}`, `**${short}** ${asks}\n\n${scene}`]) {
				assert.equal(withWrittenEnding(`${feedback}\n\n${copy}`, step), `${feedback}\n\n${written.question}`, copy);
				assert.equal(withoutWordsAfterQuestion(`${feedback}\n\n${copy} alpha bravo`, step), `${feedback}\n\n${copy}`, `while it runs, ${copy}`);
			}
			assert.equal(withWrittenEnding(`${feedback}\n\n${scene} ${asks} Alpha bravo. ${short}`, step), `${feedback}\n\nAlpha bravo.\n\n${written.question}`, 'words between its sentences stay');
			assert.equal(withWrittenEnding(`${feedback}\n\nAlpha\n\n${short.slice(0, -1)}\n\nBravo\n\n${scene} ${asks}`, step), `${feedback}\n\nAlpha\n\nBravo\n\n${written.question}`, 'a line break ends a sentence too, with no end mark');
			assert.equal(withWrittenEnding(`${feedback}\n\nSo ${written.question}`, step), `${feedback}\n\nSo\n\n${written.question}`, 'a whole copy is one after a word too');
			// What the rule gives up: a sentence that runs on from other words is no piece. The tutor's words then all show, stay and count.
			const near = `${feedback}\n\n${scene} ${asks} Please ${short.toLowerCase()} Alpha bravo.`;
			assert.equal(withoutWordsAfterQuestion(near, step), near);
			assert.equal(withWrittenEnding(near, step), `${near}\n\n${written.question}`);
		}
	});

	// Second review of PR 722, 2026-12-27: with that rule for longer sentences too, a copy with "So what would each look like?" in it was
	// no copy. The scene showed twice, its words were counted twice, and an answer after no help at all was stored "with help".
	it('takes a copy with a word more before a longer sentence for the copy, so the question shows once and counts as no help', () => {
		let copies = 0;
		for (const { prompt: question, keyIdeas } of curatedLibrary().flatMap(({ id }) => [...curatedById(id)!.checks.values()].flat())) {
			const step: Step = { kind: 'room-next', roomTitle: 'Room', open, next: { question, keyIdeas } };
			const sentences = question.match(/[^.?!]+[.?!]+["”’)]*/gu)!.map((sentence) => sentence.trim());
			for (const [index, sentence] of sentences.entries()) {
				if (sentence.split(' ').length <= 4) continue;
				const near = `Yes, that is right.\n\n${[...sentences.slice(0, index), `So ${sentence[0]!.toLowerCase()}${sentence.slice(1)}`, ...sentences.slice(index + 1)].join(' ')}`;
				const finished = withWrittenEnding(near, step);
				assert.equal(finished, `Yes, that is right.\n\nSo\n\n${question}`);
				assert.equal(withoutWordsAfterQuestion(`${near} Alpha bravo.`, step), near, 'while it runs');
				assert.equal(sawHelp({ text: finished, revealed: false, afterRight: true }), false, question);
				copies += 1;
			}
		}
		assert.ok(copies > 300);
	});

	// Second review of PR 722, 2026-12-27: every mark before the first word between the copy's sentences went. "−3 never gets there"
	// became "3 never gets there", and a code block lost its opening fence, so its closing one took the explanation and the written
	// question into the block, where the grade counts no words.
	it('keeps the tutor\'s own words with the marks they open and close on, and drops only the marks of the copy', () => {
		const [how, say] = ['How would you count the items in a list recursively?', 'Say what the smaller problem is and how you use its answer.'];
		const counting = { question: `${how} ${say}`, keyIdeas: ['count the rest'] };
		const step: Step = { kind: 'room-next', roomTitle: 'Recursive step', open, next: counting };
		for (const own of ['−3 never gets there.', '`f(0)` stops at `0`.', '```js\nf(n - 1)\n```\n\nThen it adds one.', 'Then it adds one.\n\n```js\nf(n - 1)\n```', '- One item.\n- Two items.', '> The rest of the list.\n\nYou wrote that.', '**Smaller** by one.', 'It is **smaller.**', 'You wrote "the rest"', '…and one more.']) {
			for (const [open1, close1, open2] of [['', '', ''], ['**', '**', '**'], ['“', '”', '“'], ['> ', '', '> ']]) {
				assert.equal(withWrittenEnding(`Good.\n\n${open1}${how}${close1}\n\n${own}\n\n${open2}${say}`, step), `Good.\n\n${own}\n\n${counting.question}`);
			}
			assert.equal(withWrittenEnding(`${own}\n\n**${counting.question}**`, step), `${own}\n\n${counting.question}`, 'before a whole copy');
			assert.equal(withWrittenEnding(own, step), `${own}\n\n${counting.question}`, 'with no copy');
		}
		assert.equal(withWrittenEnding(`Good. ${how.replace('?', ' ?')} Alpha. ${say}`, step), `Good.\n\nAlpha.\n\n${counting.question}`, 'a space before the question mark, as in French');
		assert.equal(withWrittenEnding(`Good. ${say}\n- ${how}`, step), `Good.\n\n${counting.question}`, 'a bullet between swapped sentences, with no words, is the copy\'s own');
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
