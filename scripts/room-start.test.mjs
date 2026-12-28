import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { deriveMap, drawMap } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { stepNote } from '../src/learning/step.ts';
import { conversationOpening, roomOpening, roomStartStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure case: a learner places on a curated map, begins a room, and the tutor opens with its own
// "a few questions to see what you already know" diagnostic, re-asking what placement just asked
// (9 of 9 simulated learners on the preview, 2026-12-05). The begun room's placement result must
// set the first move: teach what they missed, finish what was half there, ask what they had.
// Failure case 2: "Begin with" sent a message in the learner's name ("I want to start with ...") and the
// room opened like a chat thread (founder, 2026-12-06). Code now writes the opening on screen: the room,
// its lesson when the learner missed it, and one question. The learner's first message answers it.
const owner = 'learner-room';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);

async function placed(answers) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(home, curated.map);
	for (const [roomId, grade] of Object.entries(answers)) {
		const map = await store.latestMap(home, [owner]);
		const check = await gradePlacement(async () => JSON.stringify(grade), { map, checks: await store.checks(home, [owner]), roomId,
			check: curated.checks.get(roomId)[0], answer: grade.result === 'dontKnow' ? '' : 'an answer', at: '2026-12-05T20:00:00.000Z', model: 'test' });
		await store.recordCheck(home, check);
	}
	return store;
}

/** An answer in the room from an earlier sitting: a spaced check comes back to a room the learner studied. */
async function studied(store, roomId) {
	const earlier = `${owner}:earlier`;
	await store.linkMap(earlier, home, roomId);
	const [placement] = (await store.checks(home, [owner])).filter((check) => check.roomId === roomId);
	await store.recordCheck(earlier, { ...placement, kind: 'recall', result: 'wrong', submissionId: 'answer-1', callId: 'grade-1', turn: 0 });
	return store;
}

async function begin(store, roomId, n = 1) {
	const id = `${owner}:room-${n}`;
	await store.linkMap(id, home, roomId);
	return roomStartStep(store, id);
}

test('a room placement missed opens by teaching it, then its next check', async () => {
	const store = await placed({ 'base-case': { result: 'dontKnow' }, 'recursive-step': { result: 'wrong', misconception: 'thinks the number can grow' }, 'call-stack': { result: 'correct' } });
	try {
		const step = await begin(store, 'base-case');
		assert.equal(step.kind, 'room-start');
		assert.equal(step.move, 'teach');
		assert.equal(step.placementQuestion, curated.checks.get('base-case')[0].prompt);
		assert.equal(step.question, curated.checks.get('base-case')[1].prompt, 'the spent placement question is not asked again');
		assert.deepEqual(step.placed.map((room) => room.mark), ['new to them', 'new to them', 'had it']);
		assert.equal(step.lesson, curated.lessons.get('base-case'), 'a missed room opens on its written lesson');
		// Simulated novices were taught the very answer to the question that followed (2026-12-06 re-run).
		for (const idea of curated.checks.get('base-case')[1].keyIdeas) assert.ok(!step.lesson.includes(idea), `the lesson does not give away "${idea}"`);
		const note = stepNote(step);
		assert.match(note, /run no diagnostic of your own/);
		assert.match(note, /The learner's message is their answer to that question/);
		assert.ok(note.includes(step.lesson) && note.includes(step.question), 'the tutor knows what the screen showed');
		const id = `${owner}:room-1`;
		assert.deepEqual(await roomOpening(store, id), { roomTitle: 'Base case', canDo: step.canDo, move: 'teach', lesson: step.lesson, question: step.question },
			'the opening holds no placement answers or key ideas');
		const wrong = await begin(store, 'recursive-step', 2);
		assert.equal(wrong.move, 'teach');
		assert.match(stepNote(wrong), /thinks the number can grow/);
	} finally { await store.close(); }
});

test('a room half there is finished; a room they had, or one not placed, opens on a check', async () => {
	const store = await placed({ 'base-case': { result: 'correct' }, 'recursive-step': { result: 'partial' } });
	try {
		const half = await begin(store, 'recursive-step');
		assert.equal(half.move, 'finish');
		assert.equal(half.lesson, curated.lessons.get('recursive-step'));
		const had = await begin(store, 'base-case', 2);
		assert.equal(had.move, 'ask');
		assert.equal(had.question, curated.checks.get('base-case')[1].prompt);
		assert.equal(had.lesson, undefined, 'a room they had opens on its question alone');
		assert.match(stepNote(had), /they had it/);
		const later = curated.map.rooms[3].id;
		const fresh = await begin(store, later, 3);
		assert.equal(fresh.move, 'ask');
		assert.equal(fresh.question, curated.checks.get(later)[0].prompt, 'a room placement never asked opens on its first check');
		assert.equal(fresh.placementQuestion, undefined);
	} finally { await store.close(); }
});

test('only a conversation begun at a room of a curated map gets this opening', async () => {
	const store = await placed({});
	try {
		assert.equal(await roomStartStep(store, `${owner}:plain`), undefined);
		assert.equal(await roomOpening(store, `${owner}:plain`), undefined);
		const drawnHome = `${owner}:drawn`;
		const drawn = drawMap({ goal: 'Write loops', rooms: [{ id: 'for', title: 'For loops', canDo: 'Write a for loop' },
			{ id: 'while', title: 'While loops', canDo: 'Write a while loop' }, { id: 'break', title: 'Break', canDo: 'Stop a loop early' },
			{ id: 'nested', title: 'Nested loops', canDo: 'Write a loop in a loop', goal: true }],
			doors: [{ from: 'for', to: 'while' }, { from: 'while', to: 'break' }, { from: 'break', to: 'nested' }] }).value;
		await store.saveMap(drawnHome, drawn);
		await store.linkMap(`${owner}:practice`, drawnHome, 'for');
		assert.equal(await roomStartStep(store, `${owner}:practice`), undefined);
		assert.equal((await begin(store, 'base-case')).move, 'ask', 'no placement answer: ask the first check');
	} finally { await store.close(); }
});

// Failure case 3 (PEDAGOGY.md rules 1 and 5, 2026-12-06 audit): the learner's first answer in a begun room
// answered no tutor message, so the judge skipped it. The north star lost a real answer, and an answer
// given right under the room's lesson was never marked as help. It is graded against the opening's
// question, and counts as help when the screen showed the lesson.
test('the first answer in a begun room is graded against its opening, as help when the lesson showed', async () => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const store = await placed({ 'base-case': { result: 'dontKnow' }, 'recursive-step': { result: 'partial' }, 'call-stack': { result: 'correct' } });
	try {
		for (const [n, roomId, helped] of [[1, 'base-case', true], [2, 'call-stack', false], [3, 'recursive-step', true]]) {
			await begin(store, roomId, n);
			const id = `${owner}:room-${n}`;
			const prompts = [];
			const complete = async (prompt) => { prompts.push(prompt); return JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }); };
			const snapshot = { revision: 1, submissions: [{ id: 'first', text: 'It stops at the smallest case and returns there.', outcome: 'completed' }],
				messages: [{ role: 'user', submissionId: 'first', text: 'It stops at the smallest case and returns there.' }] };
			assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: 'first' }), { grade: 'recorded' });
			const opening = await roomOpening(store, id);
			assert.ok(prompts.length === 1 && prompts[0].includes(opening.question), 'graded against the question the screen showed');
			const [check] = await store.checks(id, [owner]);
			assert.equal(check.roomId, roomId);
			assert.equal(check.seenHelp, helped, helped ? 'an answer under the lesson is help' : 'a bare question is the learner\'s own work');
			const state = deriveMap(curated.map, await store.mapChecks(home, [owner]), []);
			const room = state.rooms.find((room) => room.id === roomId);
			const independent = room.toClear.steps.filter(({ step }) => step === 'own' || step === 'recall');
			assert.deepEqual(independent.map(({ done }) => done), [!helped, !helped], roomId);
			assert.equal(check.aided, helped);
			assert.equal(check.helpFrom, helped ? 'lesson' : undefined, 'the check says the lesson was the help');
			assert.equal(room.helpWasReading, false, 'a lesson is help, not a reading');
		}
		// Any other conversation's first message still answers nothing.
		const other = `${owner}:plain`;
		const snapshot = { revision: 1, submissions: [{ id: 'x', text: 'Teach me recursion.', outcome: 'completed' }], messages: [] };
		assert.deepEqual(await judgeSubmission({ store, complete: async () => { throw new Error('no call'); }, conversationId: other, snapshot, submissionId: 'x' }), { map: 'waiting' });
	} finally {
		await store.close();
	}
});

// Failure case 4 (founder, 2026-12-08): Socratink assigned no reading, so a room taught only by the tutor
// or a model-written lesson. A room with an assigned reading (a real text a person checked) opens on it
// the first time the learner studies the room, in place of the lesson, and the answer under it is help.
// A room they had at placement, or one they studied before, opens without it: a later check stays unaided.
const utilHome = curatedHomeId(owner, 'utilitarianism');
const util = curatedAtHome(utilHome);

async function utilPlaced(answers) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(utilHome, util.map);
	for (const [roomId, grade] of Object.entries(answers)) {
		const check = await gradePlacement(async () => JSON.stringify(grade), { map: await store.latestMap(utilHome, [owner]), checks: await store.checks(utilHome, [owner]),
			roomId, check: util.checks.get(roomId)[0], answer: grade.result === 'dontKnow' ? '' : 'an answer', at: '2026-12-08T18:00:00.000Z', model: 'test' });
		await store.recordCheck(utilHome, check);
	}
	return store;
}

test('a room with an assigned reading opens on it the first time, in place of the lesson', async () => {
	const store = await utilPlaced({ consequences: { result: 'dontKnow' }, 'principle-of-utility': { result: 'correct' } });
	try {
		const id = `${owner}:util-1`;
		await store.linkMap(id, utilHome, 'consequences');
		const step = await roomStartStep(store, id);
		const reading = util.readings.get('consequences');
		assert.ok(reading, 'the consequences room has a reading');
		assert.equal(step.move, 'teach');
		assert.deepEqual(step.reading, reading);
		assert.equal(step.lesson, undefined, 'the reading replaces the lesson');
		const note = stepNote(step);
		assert.ok(note.includes(reading.title) && note.includes(reading.section), 'the tutor knows what the screen showed');
		assert.match(note, /what they recall from that reading/);
		assert.deepEqual((await roomOpening(store, id)).reading, reading);
		const had = `${owner}:util-2`;
		await store.linkMap(had, utilHome, 'principle-of-utility');
		assert.equal((await roomOpening(store, had)).reading, undefined, 'a room they had at placement skips the reading');
		const never = `${owner}:util-3`;
		await store.linkMap(never, utilHome, 'rights-objection');
		assert.ok((await roomOpening(store, never)).reading, 'a room placement never asked opens on its reading');
	} finally { await store.close(); }
});

test('the answer under a reading is help; a later visit to the room shows no reading', async () => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const store = await utilPlaced({});
	try {
		const first = `${owner}:util-1`;
		await store.linkMap(first, utilHome, 'rights-objection');
		const complete = async () => JSON.stringify({ roomId: 'rights-objection', kind: 'recall', unprompted: true, aided: false, result: 'partial' });
		const snapshot = { revision: 1, submissions: [{ id: 'a', text: 'They saved three by killing one, but he had a right to life.', outcome: 'completed' }],
			messages: [{ role: 'user', submissionId: 'a', text: 'They saved three by killing one, but he had a right to life.' }] };
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: first, snapshot, submissionId: 'a' }), { grade: 'recorded' });
		const [check] = await store.checks(first, [owner]);
		assert.equal(check.seenHelp, true, 'an answer from memory of the reading is help, not unaided work');
		assert.equal(check.aided, true, 'the reading counts even when the opening move is ask');
		assert.equal(check.helpFrom, 'reading');
		const room = deriveMap(util.map, await store.mapChecks(utilHome, [owner]), []).rooms.find(({ id }) => id === 'rights-objection');
		assert.deepEqual([room.helped, room.helpWasReading], [true, true], 'the map says "After the reading", not "You had help here"');
		const view = mapView(util.map, await store.mapChecks(utilHome, [owner])).rooms.find(({ id }) => id === 'rights-objection');
		assert.equal(view.helpWasReading, true);
		assert.ok((await roomOpening(store, first)).reading, 'the room that showed it keeps showing it');
		const later = `${owner}:util-2`;
		await store.linkMap(later, utilHome, 'rights-objection');
		assert.equal((await roomOpening(store, later)).reading, undefined, 'a later visit, such as a due check, is unaided');
	} finally { await store.close(); }
});

// Failure case 5 (first-visit walk of the PR 442 preview, 2026-12-09): a learner began "updating" on
// the base-rates map and answered "9 out of 108, under 10%", which is right. The tutor did the sum
// itself, used 900 healthy people instead of 990, quoted "1/108" the learner never wrote, and called
// the answer wrong. The note now carries the check's key ideas and says to work through the learner's
// own numbers against them before calling any part wrong. The screen still never shows them.
test('the tutor judges the first answer in a begun room against its key ideas, never its own sum', async () => {
	const ratesHome = curatedHomeId(owner, 'base-rates');
	const rates = curatedAtHome(ratesHome);
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(ratesHome, rates.map);
		const id = `${owner}:rates-1`;
		await store.linkMap(id, ratesHome, 'updating');
		const step = await roomStartStep(store, id);
		const check = rates.checks.get('updating')[0];
		assert.equal(step.question, check.prompt);
		assert.deepEqual(step.keyIdeas, check.keyIdeas);
		const note = stepNote(step);
		for (const idea of check.keyIdeas) assert.ok(note.includes(idea), `the tutor knows the key idea "${idea}"`);
		assert.match(note, /Before you call any part of their answer wrong, work through their own numbers/);
		assert.match(note, /quote only what they wrote/);
		// The ink under the learner's words shows only when the reply quotes them (ink-marks.ts; prod walk 2026-12-19: 0 of 5).
		assert.match(note, /quote one short phrase of their answer word for word, in double quote marks/);
		const opening = await roomOpening(store, id);
		assert.equal('keyIdeas' in opening, false, 'the learner never sees the key ideas');
		assert.ok(!JSON.stringify(opening).includes('99 false positives'));
	} finally { await store.close(); }
});

test('a due room opens on a written question held back for that day, and the first message is graded on that question\'s key', async (t) => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { dueCheckStep } = await import('../src/server/due-check.ts');
	const store = await studied(await placed({ 'base-case': { result: 'dontKnow' } }), 'base-case');
	t.after(() => store.close());
	const written = curatedAtHome(home).checks.get('base-case');
	const complete = (prompts) => async (prompt) => {
		prompts.push(prompt);
		return JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	};
	// Three later checks, days apart: the held-back last question, then the first question again, then round again.
	for (const [later, expected, day] of [[0, written.at(-1), '07'], [1, written[0], '14'], [2, written.at(-1), '28']]) {
		const id = `${owner}:due-asked-${later}`;
		await store.linkMap(id, home, 'base-case');
		const now = new Date(`2026-12-${day}T20:00:00Z`);
		const step = await dueCheckStep(store, id, now);
		assert.deepEqual(step, { kind: 'due-check', roomId: 'base-case', title: 'Base case', canDo: step.canDo, question: expected.prompt, keyIdeas: expected.keyIdeas, later },
			`later check ${later}`);
		if (later === 0) assert.ok(!(await roomStartStep(store, id) ?? {}).question?.includes(step.question), 'a question no sitting in the room asks');
		const opening = await conversationOpening(store, id, { now: () => now });
		assert.deepEqual(opening, { move: 'due', roomTitle: step.title, question: step.question }, 'the screen shows the question, never a key');
		const note = stepNote(step);
		assert.ok(note.includes(`"${step.question}"`), 'the tutor knows what the screen asked, word for word');
		assert.match(note, /answer to that question/);
		assert.doesNotMatch(note, /Make this reply one unaided question/, 'the tutor does not ask a second question first');
		// Failure case (first-visit walk, 2026-12-09): a tutor with no key did the sum itself and called a right answer wrong.
		for (const idea of expected.keyIdeas) assert.ok(note.includes(`"${idea}"`), `the tutor judges against "${idea}"`);
		const snapshot = { submissions: [{ id: 'answer', text: 'It stops when the count reaches zero.', outcome: 'completed', step }], messages: [] };
		const prompts = [];
		assert.deepEqual(await judgeSubmission({ store, complete: complete(prompts), conversationId: id, snapshot, submissionId: 'answer', now }), { grade: 'recorded' });
		assert.equal(prompts.length, 1);
		assert.ok(prompts[0].includes(step.question), 'graded against the question the screen showed');
		assert.match(prompts[0], /roomId: must be "base-case"/, 'graded on the due room only');
		for (const idea of expected.keyIdeas) assert.ok(prompts[0].includes(`- ${idea}`), `the key holds "${idea}"`);
		// Failure case (engine audit, 2026-12-14): a key that does not belong to the question asked cannot be met.
		assert.ok(!prompts[0].includes(`- ${step.canDo}`), 'the room\'s goal is not the key to a written question');
		for (const idea of written.filter((check) => check !== expected).flatMap((check) => check.keyIdeas)) {
			assert.ok(!prompts[0].includes(idea), `not "${idea}", the key to a question the screen did not ask`);
		}
		const [check] = (await store.checks(id, [owner])).filter((entry) => entry.kind !== 'placement');
		assert.equal(check.roomId, 'base-case');
		assert.equal(check.aided, false, 'nothing above the question helped');
		assert.equal(check.seenHelp, false);
		assert.equal(check.later, later, 'the stored answer says which later check it was, so the north star can count the unseen one');
	}
	// No other stored answer carries the mark.
	assert.ok((await store.mapChecks(home, [owner])).filter((entry) => entry.later === undefined).length >= 2);
});

test('the due request is not an answer; the next submission answers the tutor without opening help', async (t) => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { dueCheckStep } = await import('../src/server/due-check.ts');
	const store = await studied(await placed({ 'base-case': { result: 'dontKnow' } }), 'base-case');
	t.after(() => store.close());
	const id = `${owner}:due`;
	await store.linkMap(id, home, 'base-case');
	const now = new Date('2026-12-07T20:00:00Z');
	// A conversation opened before the room showed its question (stored step without one) still starts with a request.
	const { question: _shown, ...step } = await dueCheckStep(store, id, now);
	assert.equal(step.kind, 'due-check');
	const question = 'When does a recursive countdown stop?';
	const snapshot = { submissions: [{ id: 'request', text: 'I am ready for a check on this room from memory.', outcome: 'completed', step }],
		messages: [{ role: 'assistant', submissionId: 'request', text: question }] };
	const prompts = [];
	const complete = async (prompt) => {
		prompts.push(prompt);
		return JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	};
	const judge = (submissionId) => judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId, now });
	const lookup = t.mock.method(store, 'linkedRoom');
	assert.deepEqual(await judge('request'), { grade: 'skipped' });
	assert.equal(lookup.mock.callCount(), 0, 'skip before looking up the curated opening');
	assert.equal(prompts.length, 0);
	assert.deepEqual(await store.checks(id, [owner]), []);
	snapshot.submissions.push({ id: 'answer', text: 'It stops when the count reaches zero.', outcome: 'completed' });
	assert.deepEqual(await judge('answer'), { grade: 'recorded' });
	assert.equal(prompts.length, 1);
	assert.ok(prompts[0].includes(question));
	const [check] = await store.checks(id, [owner]);
	assert.equal(check.submissionId, 'answer');
	assert.equal(check.seenHelp, false);
});

// Real-model run 49613693899 (2026-12-15): after a wrong answer the tutor's reply held the answer, so the app kept it
// behind a See it card, and the written question it ended on was never shown. Code still counted that question as
// asked, so the press of See it was taken as the learner's answer to it.
test('a reply kept behind a See it card asked nothing: See it shows the explanation and then the written question', async () => {
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const store = await placed({});
	try {
		const roomId = curated.map.rooms[3].id;
		const [, second, third, last] = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));
		const id = `${owner}:room-1`;
		const start = await begin(store, roomId);
		const onSecond = { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third };
		const card = { kind: 'reveal-consent', submitLabel: 'Continue', items: [{ name: 'item', prompt: 'See the answer?', required: true, multiple: false,
			choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }] };
		const kept = (submissionId) => ({ role: 'assistant', submissionId, text: '', data: { questionnaire: [card] } });
		const shown = [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: `That holds. ${second.question}` },
			{ role: 'user', submissionId: '2', text: 'A wrong answer.' }];
		const state = { submissions: [{ id: '1', outcome: 'completed', step: start }, { id: '2', outcome: 'completed', step: onSecond }], messages: [...shown, kept('2')] };

		const seeIt = await roomNextStep(store, id, state, { text: 'Questionnaire answers:\n- See the answer?: See it', seeIt: true });
		assert.deepEqual(seeIt, { ...onSecond, seeIt: true }, 'the press is not an answer: the answered question and the hidden one stay as they were');
		const note = stepNote(seeIt);
		assert.match(note, /pressed See it/);
		assert.ok(note.includes(`word for word: "${third.question}"`), note);
		assert.doesNotMatch(note, /is their answer to it/);
		for (const idea of third.keyIdeas) assert.ok(!note.includes(idea), 'the key to the next question stays out of the note that asks it');

		// The explanation was shown with the written question at its end: the next message answers that question.
		const afterSeeIt = { submissions: [...state.submissions, { id: '3', outcome: 'completed', step: seeIt }],
			messages: [...state.messages, { role: 'user', submissionId: '3', text: 'See it' }, { role: 'assistant', submissionId: '3', text: `Here is why. ${third.question}` }] };
		assert.deepEqual(await roomNextStep(store, id, afterSeeIt, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: third, repair: 'offer' },
			'the room\'s last written question is held back for a later day: the sitting ends on the third');

		// Try once more is the learner's own move. Their second try answers the question they saw, on its own key.
		assert.deepEqual(await roomNextStep(store, id, state, { text: 'Questionnaire answers:\n- See the answer?: Try once more', tryOnceMore: true }),
			{ kind: 'room-help', roomTitle: start.roomTitle, open: second }, 'the question they saw stays open, and the tutor is told which one it is');
		const afterRetry = { submissions: [...state.submissions, { id: '3', outcome: 'completed', tryOnceMore: true }], messages: state.messages };
		assert.deepEqual(await roomNextStep(store, id, afterRetry, { text: 'A second try.' }), onSecond);

		// The last written question: See it shows the explanation and ends the room, with no new question.
		const onLast = { kind: 'room-next', roomTitle: start.roomTitle, open: last };
		const lastKept = { submissions: [{ id: '1', outcome: 'completed', step: start }, { id: '2', outcome: 'completed', step: onLast }], messages: [...shown, kept('2')] };
		const end = await roomNextStep(store, id, lastKept, { text: 'Questionnaire answers:\n- See the answer?: See it', seeIt: true });
		assert.deepEqual(end, { ...onLast, seeIt: true });
		assert.match(stepNote(end), /pressed See it[\s\S]*Ask no new question\. Socratink ends the room under your reply/);
	} finally {
		await store.close();
	}
});

// Failure case 4 (guard run 49475055238, 2026-12-15): after the room's first answer the tutor wrote its own
// questions, two in one reply in 2 of 5 chats, and the grader judged the answers against no key. A room with
// a written question left asks that one: the note gives it word for word, the next answer is the learner's
// answer to it, and the grade uses its key ideas.
// Dogfood 2026-12-15: code shows the written question, so the tutor never wrote it. A hint turn carried no note, and
// "I don't know" was an answer on the first message and a help request later.
test('a hint leaves the written question open and names it for the tutor; "I don\'t know" spends it with an explanation', async () => {
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const { writtenEnding } = await import('../src/learning/step.ts');
	const store = await placed({});
	try {
		const roomId = curated.map.rooms[3].id;
		const [, second, third] = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));
		const id = `${owner}:room-1`;
		const start = await begin(store, roomId);
		const state = { submissions: [{ id: '1', outcome: 'completed', step: start }],
			messages: [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: 'That holds.' }] };

		for (const text of ['Can I get a hint?', 'a clue please', 'Steering: smaller step. The last turn moved too fast.']) {
			const help = await roomNextStep(store, id, state, { text });
			assert.deepEqual(help, { kind: 'room-help', roomTitle: start.roomTitle, open: second }, text);
			const note = stepNote(help);
			assert.ok(note.includes(`"${second.question}"`), 'the note names the question on the learner\'s screen');
			assert.match(note, /not answered it yet/);
			assert.match(note, /Ask no question of your own/);
			assert.ok(!note.includes(third.question), 'the next question is not named');
			assert.equal(writtenEnding(help), second.question, 'Socratink shows the same question again under the help, never a new one');
			// The question is still open after the help: the next message answers it.
			const after = { submissions: [...state.submissions, { id: '2', outcome: 'completed', step: help }],
				messages: [...state.messages, { role: 'user', submissionId: '2', text }, { role: 'assistant', submissionId: '2', text: 'A clue.' }] };
			assert.deepEqual(await roomNextStep(store, id, after, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third, repair: 'offer' });
			// Help that held too much is kept behind a See it card. Pressing See it answers nothing either.
			assert.deepEqual(await roomNextStep(store, id, after, { text: 'Questionnaire answers:\n- See the answer?: See it', seeIt: true }), help, 'a press of See it on kept help');
		}

		for (const text of ["I don't know", 'I don’t know', 'idk', 'just tell me the answer']) {
			const gaveUp = await roomNextStep(store, id, state, { text });
			assert.deepEqual(gaveUp, { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third, noAttempt: true }, text);
			const note = stepNote(gaveUp);
			assert.match(note, /did not try it/);
			assert.match(note, /Explain the idea/);
			assert.doesNotMatch(note, /is their answer to it/);
			assert.equal(writtenEnding(gaveUp), third.question, 'a different question follows the explanation (PEDAGOGY rule 3)');
		}
	} finally { await store.close(); }
});

// Dogfood 2026-12-15 (live since PR 532): a side question, or a bare "ok", counted as the answer. It spent the written
// question, and three of them ended the room. A message that code can tell is not an answer keeps the question open.
test('a side question or a bare acknowledgement is not the answer: the written question stays open and nothing is graded', async () => {
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { writtenEnding } = await import('../src/learning/step.ts');
	const store = await placed({});
	try {
		const roomId = curated.map.rooms[3].id;
		const [, second, third] = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));
		const id = `${owner}:room-1`;
		const start = await begin(store, roomId);
		const base = [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: 'That holds.' }];
		const state = { submissions: [{ id: '1', outcome: 'completed', step: start }], messages: base };
		// Prod swarm 2026-12-19: an argument about the last grade and a request for another topic each spent a question.
		for (const text of ['Wait, what do you mean by a frame? Can you explain that word first?', 'Sorry, what does "unfinished call" mean? Is that the same as a loop?', 'ok thanks', 'Can you explain that again?',
			'I think my answer was right, why not? You asked me that and I told you.', 'I think my answer was right. Why not?', 'I was right, why did you mark me wrong?', 'Can we try another topic?']) {
			const help = await roomNextStep(store, id, state, { text });
			assert.deepEqual(help, { kind: 'room-help', roomTitle: start.roomTitle, open: second }, text);
			assert.equal(writtenEnding(help), second.question, 'the same question shows again');
			assert.match(stepNote(help), /it is not an answer/);
			// The judge stores no grade for it, and makes no grade call.
			let calls = 0;
			const complete = async () => { calls += 1; return JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'wrong' }); };
			const snapshot = { revision: 1, submissions: [{ id: '1', text: 'An answer.', outcome: 'completed', step: start }, { id: '2', text, outcome: 'completed', step: help }],
				messages: [...base, { role: 'user', submissionId: '2', text }, { role: 'assistant', submissionId: '2', text: 'Here is what that means.' }] };
			assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: '2' }), { grade: 'skipped' }, text);
			assert.equal(calls, 0);
			// Their real answer comes next, and it answers the same question.
			assert.deepEqual(await roomNextStep(store, id, { submissions: snapshot.submissions, messages: snapshot.messages }, { text: 'Each call keeps a frame, and too many is a stack overflow.' }),
				{ kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third, repair: 'offer' });
		}
		// An attempt that is phrased as a question, or hedged, is still an answer.
		for (const text of ['Is it a stack overflow?', 'Why? Because each call keeps its own frame.', 'How about a stack overflow?', 'A frame for each call, I think. Is that right?']) {
			assert.equal((await roomNextStep(store, id, state, { text })).kind, 'room-next', text);
		}
	} finally { await store.close(); }
});

// The same on the first message of a room, where side questions about the lesson are most likely. The answer that
// follows a help turn is never the learner's own work, even in a room that opened with no lesson.
test('a first message that is not an answer keeps the opening question open, and the answer after it counts as helped', async () => {
	const { roomNextStep, roomOpeningStep } = await import('../src/server/room-start.ts');
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { writtenEnding } = await import('../src/learning/step.ts');
	const store = await placed({ 'call-stack': { result: 'correct' } });
	try {
		const roomId = 'call-stack';
		const start = await begin(store, roomId);
		assert.equal(start.lesson, undefined, 'a room they had opens on its question alone');
		const id = `${owner}:room-1`;
		const opening = { question: start.question, keyIdeas: start.keyIdeas };
		assert.deepEqual(await roomOpeningStep(store, id, { text: 'It stacks one frame for each call.' }), start, 'an answer is an answer');
		for (const text of ['Can I get a hint?', 'What is a frame?', 'ok']) {
			const help = await roomOpeningStep(store, id, { text });
			assert.deepEqual(help, { kind: 'room-help', roomTitle: start.roomTitle, open: opening, start }, text);
			assert.equal(writtenEnding(help), start.question);
			const messages = [{ role: 'user', submissionId: '1', text }, { role: 'assistant', submissionId: '1', text: 'Here is what that means.' }];
			const next = await roomNextStep(store, id, { submissions: [{ id: '1', outcome: 'completed', step: help }], messages }, { text: 'It stacks one frame for each call.' });
			assert.equal(next.kind, 'room-next');
			assert.deepEqual(next.open, opening, 'the answer that follows answers the opening question');
			assert.equal(next.next.question, start.next.question);
		}
		const help = await roomOpeningStep(store, id, { text: 'What is a frame?' });
		const answer = 'It stacks one frame for each call.';
		const next = { kind: 'room-next', roomTitle: start.roomTitle, open: opening, next: start.next };
		const prompts = [];
		const complete = async (prompt) => { prompts.push(prompt); return JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }); };
		const snapshot = { revision: 1, submissions: [{ id: '1', text: 'What is a frame?', outcome: 'completed', step: help }, { id: '2', text: answer, outcome: 'completed', step: next }],
			messages: [{ role: 'user', submissionId: '1', text: 'What is a frame?' }, { role: 'assistant', submissionId: '1', text: 'A frame is the memory one call uses.' },
				{ role: 'user', submissionId: '2', text: answer }, { role: 'assistant', submissionId: '2', text: 'Yes.' }] };
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: '1' }), { grade: 'skipped' });
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: '2' }), { grade: 'recorded' });
		assert.ok(prompts.length === 1 && prompts[0].includes(start.question), 'graded against the question the screen showed');
		const [check] = await store.checks(id, [owner]);
		assert.equal(check.roomId, roomId);
		assert.equal(check.seenHelp, true, 'an answer after a help turn is not the learner\'s own work');
		// The room's opening on the screen stays the one the learner saw, now that its question has an answer.
		const { conversationOpening } = await import('../src/server/room-start.ts');
		assert.equal((await conversationOpening(store, id, { snapshot: async () => snapshot })).question, start.question);
		const room = deriveMap(curated.map, await store.mapChecks(home, [owner]), []).rooms.find((entry) => entry.id === roomId);
		assert.deepEqual(room.toClear.steps.filter(({ step }) => step === 'own' || step === 'recall').map(({ done }) => done), [false, false]);
	} finally { await store.close(); }
});

// Audit review 2026-12-15: a short hint that the tutor did not mark gave own credit to the answer after it. Code knows
// a help turn came between the question and the answer, so the credit rule does not rest on the tutor's mark.
test('an answer that follows a hint later in the room counts as helped, on that question\'s key, whatever the tutor marked', async () => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const store = await placed({ 'call-stack': { result: 'correct' } });
	try {
		const roomId = 'call-stack';
		const start = await begin(store, roomId);
		const id = `${owner}:room-1`;
		const second = start.next;
		const help = { kind: 'room-help', roomTitle: start.roomTitle, open: second };
		const next = { kind: 'room-next', roomTitle: start.roomTitle, open: second };
		const answer = 'Each call keeps a frame until it returns, and too many is a stack overflow.';
		const prompts = [];
		const complete = async (prompt) => { prompts.push(prompt); return JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }); };
		const turns = (hintOutcome) => ({ revision: 1, submissions: [{ id: '1', text: 'It stacks a frame for each call.', outcome: 'completed', step: start },
			{ id: '2', text: 'Can I get a hint?', outcome: hintOutcome, step: help }, { id: '3', text: answer, outcome: 'completed', step: next }],
			messages: [{ role: 'user', submissionId: '1', text: 'It stacks a frame for each call.' }, { role: 'assistant', submissionId: '1', text: 'Yes.' },
				{ role: 'user', submissionId: '2', text: 'Can I get a hint?' }, { role: 'assistant', submissionId: '2', text: 'Think about memory.' },
				{ role: 'user', submissionId: '3', text: answer }, { role: 'assistant', submissionId: '3', text: 'Yes.' }] });
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot: turns('completed'), submissionId: '3' }), { grade: 'recorded' });
		assert.ok(prompts[0].includes(second.question), 'graded against the written question that was open');
		for (const idea of second.keyIdeas) assert.ok(prompts[0].includes(`- ${idea}`), `graded against the key idea "${idea}"`);
		const check = (await store.checks(id, [owner])).find((entry) => entry.submissionId === '3');
		assert.equal(check.seenHelp, true, 'a hint came between the question and the answer');
		// The first answer of this room had no help; the one after the hint must not be the second own answer that clears it.
		const steps = () => deriveMap(curated.map, [], []).rooms.find((entry) => entry.id === roomId).toClear.steps.filter(({ step }) => step === 'own' || step === 'recall');
		const own = async () => deriveMap(curated.map, await store.mapChecks(home, [owner]), []).rooms.find((entry) => entry.id === roomId).toClear.steps
			.filter(({ step }) => step === 'own' || step === 'recall').map(({ done }) => done);
		assert.equal(steps().length, 2);
		assert.deepEqual(await own(), [false, false], 'no own credit from an answer after a hint');
	} finally { await store.close(); }
});

test('after the first answer the tutor asks the room\'s next written question, and its answer is graded on that key', async () => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const store = await placed({});
	try {
		const roomId = curated.map.rooms[3].id;
		const fixed = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));
		const [, second, third, last] = fixed;
		const id = `${owner}:room-1`;
		const start = await begin(store, roomId);
		assert.deepEqual(start.next, second, 'the room start names the written question that follows');
		const startNote = stepNote(start);
		assert.ok(startNote.includes(`Socratink shows the room's next written question under your reply, word for word: "${second.question}"`), startNote);
		assert.match(startNote, /Ask no question yourself/);
		assert.doesNotMatch(startNote, /go on from there in this room/);
		for (const idea of second.keyIdeas) assert.ok(!startNote.includes(idea), 'the key to the next question stays out of the note that asks it');

		const reply = `That holds. ${second.question}`;
		const state = { submissions: [{ id: '1', outcome: 'completed', step: start }],
			messages: [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: reply }] };
		const next = await roomNextStep(store, id, state, { text: 'It keeps calling itself on a larger input.' });
		assert.deepEqual(next, { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third, repair: 'offer' });
		const note = stepNote(next);
		assert.ok(note.includes(second.question) && note.includes(`word for word: "${third.question}"`));
		for (const idea of second.keyIdeas) assert.ok(note.includes(idea), `the tutor judges against "${idea}"`);
		for (const idea of third.keyIdeas) assert.ok(!note.includes(idea), 'the key to the next question stays out of the note that asks it');
		assert.match(note, /quote only what they wrote/);
		assert.match(note, /quote one short phrase of their answer word for word, in double quote marks/);
		assert.doesNotMatch(stepNote({ ...next, noAttempt: true }), /quote one short phrase/, 'an answer they did not try has no words to quote');
		// A hint keeps the question open for their next answer. "I don't know" gives it up: the tutor explains and the next one shows.
		assert.deepEqual(await roomNextStep(store, id, state, { text: 'A hint, please.', cardHelp: { kind: 'hint' } }), { kind: 'room-help', roomTitle: start.roomTitle, open: second });
		assert.deepEqual(await roomNextStep(store, id, state, { text: 'I don\'t know' }), { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third, noAttempt: true }, 'giving up is not a miss to repair');
		const afterHint = { submissions: [...state.submissions, { id: '2', outcome: 'completed' }], messages: state.messages };
		assert.deepEqual(await roomNextStep(store, id, afterHint, { text: 'An answer.' }), next, 'a hint leaves the written question open');
		// The room ends when its written questions are used (Jon's card, 2026-12-15): the last one has nothing after it.
		const onThird = { kind: 'room-next', roomTitle: start.roomTitle, open: third, next: last };
		const onLast = { submissions: [...state.submissions, { id: '2', outcome: 'completed', step: next }, { id: '3', outcome: 'completed', step: onThird }], messages: state.messages };
		const end = await roomNextStep(store, id, onLast, { text: 'An answer.' });
		assert.deepEqual(end, { kind: 'room-next', roomTitle: start.roomTitle, open: last, repair: 'offer' });
		assert.match(stepNote(end), /Ask no new question\. Socratink ends the room under your reply/);
		const done = { submissions: [...onLast.submissions, { id: '4', outcome: 'completed', step: end }], messages: state.messages };
		// Until 2026-12-17 this gave no step, and the tutor then answered with no room at all (dogfood swarm on prod).
		assert.deepEqual(await roomNextStep(store, id, done, { text: 'An answer.' }), { kind: 'room-over', roomTitle: start.roomTitle },
			'after the last written question the room has none open: the room is over, and the tutor is told so');
		// A reply that failed, or that Cancel stopped, asked nothing: the written question the learner answered is still on
		// screen and still open, so their next answer is told to the tutor and graded on it (audit, 2026-12-15).
		for (const outcome of ['failed', 'aborted']) {
			const lost = { submissions: [...state.submissions, { id: '2', outcome, step: next }], messages: state.messages };
			assert.deepEqual(await roomNextStep(store, id, lost, { text: 'An answer.' }), next, `a reply that ${outcome} leaves the answered question open`);
			assert.deepEqual(await roomNextStep(store, id, { submissions: [{ id: '1', outcome, step: start }], messages: [] }, { text: 'An answer.' }),
				{ kind: 'room-next', roomTitle: start.roomTitle, open: { question: start.question, keyIdeas: start.keyIdeas }, next: second, repair: 'offer' },
				`a first reply that ${outcome} leaves the opening question open`);
		}

		const prompts = [];
		const complete = async (prompt) => { prompts.push(prompt); return JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }); };
		const snapshot = { revision: 1, submissions: [{ id: '1', text: 'An answer.', outcome: 'completed', step: start },
			{ id: '2', text: 'It keeps calling itself on a larger input.', outcome: 'completed', step: next }],
			messages: [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: reply },
				{ role: 'user', submissionId: '2', text: 'It keeps calling itself on a larger input.' }, { role: 'assistant', submissionId: '2', text: 'Yes.' }] };
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: '2' }), { grade: 'recorded' });
		assert.ok(prompts[0].includes(second.question));
		for (const idea of second.keyIdeas) assert.ok(prompts[0].includes(`- ${idea}`), `graded against the key idea "${idea}"`);
		assert.match(prompts[0], new RegExp(`roomId: must be "${roomId}"`));
		// The answer after a reply that failed or was cancelled is graded on the question that stayed open. A failed reply
		// showed nothing, so it is no help; words that a cancelled reply had already shown may have been.
		for (const [lostId, outcome, partial, seenHelp] of [['room-2', 'failed', undefined, false], ['room-3', 'aborted', 'It never reaches', true]]) {
			const lostConversation = `${owner}:${lostId}`;
			await store.linkMap(lostConversation, home, roomId);
			const answer = 'It keeps calling itself on a larger input.';
			const lost = { revision: 1, submissions: [{ id: '1', text: 'An answer.', outcome: 'completed', step: start },
				{ id: '2', text: answer, outcome, step: next }, { id: '3', text: answer, outcome: 'completed', step: next }],
				messages: [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: 'Yes.' },
					{ role: 'user', submissionId: '2', text: answer }, ...(partial ? [{ role: 'assistant', submissionId: '2', text: partial }] : []),
					{ role: 'user', submissionId: '3', text: answer }, { role: 'assistant', submissionId: '3', text: 'Yes.' }] };
			prompts.length = 0;
			assert.deepEqual(await judgeSubmission({ store, complete, conversationId: lostConversation, snapshot: lost, submissionId: '3' }), { grade: 'recorded' }, outcome);
			assert.ok(prompts[0].includes(second.question), `after a reply that ${outcome}, graded against the written question that stayed open`);
			for (const idea of second.keyIdeas) assert.ok(prompts[0].includes(`- ${idea}`), `graded against the key idea "${idea}"`);
			const check = (await store.checks(lostConversation, [owner])).find((entry) => entry.submissionId === '3');
			assert.equal(check.seenHelp, seenHelp, `help seen after a reply that ${outcome}`);
		}
	} finally { await store.close(); }
});

test('a room placement asked about opens on its second written question and goes on to the third', async () => {
	const store = await placed({ 'base-case': { result: 'correct' } });
	try {
		const start = await begin(store, 'base-case');
		const checks = curated.checks.get('base-case');
		assert.equal(start.question, checks[1].prompt);
		assert.equal(start.next.question, checks[2].prompt, 'the spent placement question is never the next one');
	} finally { await store.close(); }
});

// Jon's pick, 2026-12-16: the check on a later day asked "Can you <goal>?", which a learner can answer with "yes" and
// which has no key. It now asks a written question the learner has not seen: the room's last one, held back from every sitting.
test('a sitting never asks the room\'s last written question: it is held back for the check on a later day', async () => {
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const { sittingChecks } = await import('../src/learning/curated-maps.ts');
	const store = await placed({ 'base-case': { result: 'correct' } });
	try {
		for (const [n, roomId] of ['base-case', curated.map.rooms[3].id].entries()) {
			const written = curated.checks.get(roomId);
			const held = written.at(-1).prompt;
			assert.deepEqual(sittingChecks(written), written.slice(0, -1));
			const id = `${owner}:room-${n + 1}`;
			let step = await begin(store, roomId, n + 1);
			const submissions = [];
			const messages = [];
			const asked = [step.question];
			// Answer every question the room shows until it ends.
			for (let turn = 1; step; turn += 1) {
				submissions.push({ id: `${turn}`, outcome: 'completed', step });
				messages.push({ role: 'user', submissionId: `${turn}`, text: 'An answer.' }, { role: 'assistant', submissionId: `${turn}`, text: 'That holds.' });
				if (!step.next) break;
				asked.push(step.next.question);
				step = await roomNextStep(store, id, { submissions, messages }, { text: 'An answer.' });
			}
			assert.ok(!asked.includes(held), `${roomId}: the held-back question is not asked in the sitting`);
			// Placement spent the first question of a placed room, so its sitting asks two; a room placement never asked about asks three.
			assert.deepEqual(asked, written.slice(n === 0 ? 1 : 0, -1).map((check) => check.prompt));
		}
		assert.deepEqual(sittingChecks([{ prompt: 'Only one', keyIdeas: [] }]).map((check) => check.prompt), ['Only one'], 'a room with one question still asks it');
	} finally { await store.close(); }
});

// Dogfood swarm, 2026-12-17 (prod, real tutor): after "This room is done for now" the writing card stays open. The next
// message had no step, so the tutor got no room note: it said "Nobody had asked you that", asked "What topic or skill do
// you want to master?", ran a new diagnostic and drew a fresh map over the learner's own (3 of 3 learners who kept typing).
test('a message after the written questions ran out still tells the tutor where it is, and the tutor stays', async () => {
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const { withWrittenEnding } = await import('../src/learning/step.ts');
	const { roomDoneLine, endsRoom } = await import('../src/learning/learner-text.ts');
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const store = await placed({});
	try {
		const roomId = curated.map.rooms[3].id;
		const [, second] = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));
		const id = `${owner}:room-1`;
		const start = await begin(store, roomId);
		const onLast = { kind: 'room-next', roomTitle: start.roomTitle, open: second };
		const done = { submissions: [{ id: '1', outcome: 'completed', step: start }, { id: '2', outcome: 'completed', step: onLast }],
			messages: [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: `That holds. ${second.question}` },
				{ role: 'user', submissionId: '2', text: 'Another answer.' }, { role: 'assistant', submissionId: '2', text: `Partly.\n\n${roomDoneLine}` }] };

		const over = await roomNextStep(store, id, done, { text: 'no idea, sorry' });
		assert.deepEqual(over, { kind: 'room-over', roomTitle: start.roomTitle });
		const note = stepNote(over);
		assert.ok(note.includes(`"${start.roomTitle}"`), note);
		assert.match(note, /written questions .* are finished/);
		assert.match(note, /run no diagnostic/);
		assert.match(note, /render no skill map/i);
		assert.match(note, /do not take them back/);
		// The test ended, not the tutor (Jon, 2026-12-17): it teaches on, one question at a time, and nothing counts.
		assert.match(note, /You are now their tutor for this room, for as long as they want/);
		assert.match(note, /answer it first, in words, before any question or card of your own/, 'a question of the learner\'s own gets its answer, not a quiz (run 50184544500)');
		assert.match(note, /ask one question of your own, one at a time/);
		assert.match(note, /Nothing here is graded/);
		assert.ok(!/Ask no question/.test(note));
		assert.ok(!endsRoom(withWrittenEnding('Short answer.', over)), 'the ending is said once, under the last written question');
		assert.ok(endsRoom(withWrittenEnding('Partly.', onLast)));

		// And the message after that one: still the same room, still nothing to grade.
		const again = { submissions: [...done.submissions, { id: '3', outcome: 'completed', step: over }],
			messages: [...done.messages, { role: 'user', submissionId: '3', text: 'no idea, sorry' }, { role: 'assistant', submissionId: '3', text: 'Sure.' }] };
		assert.deepEqual(await roomNextStep(store, id, again, { text: 'Map.' }), over);

		// Such a message answers no question: nothing is graded.
		let asked = 0;
		assert.deepEqual(await judgeSubmission({ store, complete: async () => { asked += 1; return '{}'; }, conversationId: id,
			snapshot: { ...again, submissions: again.submissions.map((entry) => ({ ...entry, text: 'x' })) }, submissionId: '3' }), { grade: 'skipped' });
		assert.equal(asked, 0);

		// A reply that failed or was stopped ended nothing: the question it answered is still open.
		const failed = { ...done, submissions: [done.submissions[0], { id: '2', outcome: 'failed', step: onLast }] };
		assert.equal((await roomNextStep(store, id, failed, { text: 'Another answer.' })).kind, 'room-next');
	} finally {
		await store.close();
	}
});

// Dogfood swarm, 2026-12-17 (fault 4): "You are here" jumped from the room the learner was in to the goal room, five rooms
// on. In a room of a library map, a message with no step was graded with no key, against every room of the map, so its
// check could land on any room, and the map puts "here" on the room of the conversation's latest answer.
test('in a room of a library map, a message with no step is not graded against another room, so "You are here" stays', async () => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const store = await placed({});
	try {
		const roomId = curated.map.rooms[3].id;
		const goal = curated.map.rooms.find((room) => room.goal).id;
		assert.notEqual(goal, roomId);
		const id = `${owner}:room-1`;
		const start = await begin(store, roomId);
		const snapshot = { submissions: [{ id: '1', text: 'An answer.', outcome: 'completed', step: start }, { id: '2', text: 'The second choice, because it treats everyone the same.', outcome: 'completed' }],
			messages: [{ role: 'user', submissionId: '1', text: 'An answer.' }, { role: 'assistant', submissionId: '1', text: 'That holds. Now, which choice would you defend?' },
				{ role: 'user', submissionId: '2', text: 'The second choice, because it treats everyone the same.' }, { role: 'assistant', submissionId: '2', text: 'Defend one choice.' }] };
		const graded = { roomId: goal, kind: 'defend', unprompted: true, aided: false, result: 'correct' };
		await judgeSubmission({ store, complete: async () => JSON.stringify(graded), conversationId: id, snapshot, submissionId: '2' });
		assert.deepEqual((await store.checks(id, [owner])).filter((check) => check.roomId !== roomId).map((check) => check.roomId), [],
			'no answer in this room is stored on another room');
	} finally {
		await store.close();
	}
});

test('a later check stays the open question through help and failed replies, ends on one completed answer, and a card press after it starts no room talk', async () => {
	const { roomNextStep, dueAnswerOrHelp } = await import('../src/server/room-start.ts');
	const { withWrittenEnding } = await import('../src/learning/step.ts');
	const { roomDoneLine, laterHelpLine } = await import('../src/learning/learner-text.ts');
	const due = { kind: 'due-check', roomId: 'base-case', title: 'Base case', question: 'When does it stop?', keyIdeas: ['at the base case'], later: 1 };
	const help = dueAnswerOrHelp(due, { text: 'hint please' });
	assert.deepEqual(help, { kind: 'room-help', roomTitle: 'Base case', open: { question: due.question, keyIdeas: due.keyIdeas }, due });
	assert.equal(dueAnswerOrHelp(due, { text: 'Is it when n is 0?' }), due, 'a guess put as a question is an answer');
	assert.equal(dueAnswerOrHelp(due, { text: 'I don\'t know' }), due, 'giving up is an attempt: it is graded as a miss');
	const goal = { kind: 'due-check', roomId: 'base-case', title: 'Base case', question: 'Can you name when it stops?' };
	assert.equal(dueAnswerOrHelp(goal, { text: 'hint please' }), goal, 'a room with no written key keeps its old path');
	const state = (...sent) => ({ messages: [], submissions: sent.map(([step, outcome], index) => ({ id: String(index + 1), outcome, step })) });
	const next = (sent, input) => roomNextStep(undefined, 'learner:chat', state(...sent), input);
	const answer = { text: 'At the base case, where it returns without a call.' };
	assert.equal(await next([[help, 'completed']], answer), due, 'which later check it is travels with the step, so rotation 1 stays 1');
	assert.deepEqual(await next([[help, 'completed']], { text: 'ok' }), help);
	assert.equal(await next([[due, 'failed']], answer), due);
	assert.equal(await next([[help, 'failed'], [due, 'aborted']], answer), due);
	assert.deepEqual(await next([[help, 'completed'], [due, 'completed']], answer), { kind: 'room-over', roomTitle: 'Base case' });
	assert.deepEqual(await next([[due, 'completed'], [{ kind: 'room-over', roomTitle: 'Base case' }, 'completed']], answer), { kind: 'room-over', roomTitle: 'Base case' });
	assert.equal(await next([[due, 'completed']], { text: 'See it', seeIt: true }), undefined);
	assert.equal(await next([[due, 'completed']], { text: 'Try once more', tryOnceMore: true }), undefined);
	assert.equal(await next([[goal, 'completed']], answer), undefined, 'a drafted room goes on as before');
	assert.equal(withWrittenEnding('Look at what n does.', help), `Look at what n does.\n\n${laterHelpLine}\n\n${due.question}`);
	assert.equal(withWrittenEnding('Yes, that holds.', due), `Yes, that holds.\n\n${roomDoneLine}`);
	assert.equal(withWrittenEnding('Which part?', goal), 'Which part?');
});

// Runs 50395792518 and 50408118848: after a press of See it the tutor marked its reveal and wrote only "I've written out
// the full explanation above." The reply it pointed to was the one Socratink kept back, so the learner got no
// explanation at all (2 of about 50 presses). The step note already says the learner has not seen it. Code now checks
// the reply: one that is too short to explain anything is sent back once.
test('after See it, a reply that only points to the kept reply is sent back for the explanation', async () => {
	const { fixture, chunk, finish, finishTool, until } = await import('./durable-engine-fixture.mjs');
	const { openEngine } = await import('../src/server/durable/engine.ts');
	const { formatQuestionnaireAnswers, parseQuestionnaireDefinition } = await import('../src/questionnaire.ts');
	await fixture(async ({ requests, responses, options }) => {
		const store = await placed({});
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		// Each time the floor fires it logs one line, and one for the reply sent in its place, so prod shows whether those are any good.
		const lines = [];
		const log = console.log;
		console.log = (line, ...rest) => { if (String(line).includes('socratink_see_it_floor')) lines.push(JSON.parse(line)); else log(line, ...rest); };
		const tutorAt = (count) => until(async () => requests.flatMap((messages, index) =>
			messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (found) => found.length >= count)
			.then((found) => found[count - 1]);
		try {
			const id = `${owner}:room-see-it`;
			await store.linkMap(id, home, curated.map.rooms[3].id);
			await engine.submit(id, 'A wrong answer.');
			const first = await tutorAt(1);
			chunk(responses[first], { content: 'Not quite. The answer is the rest of the list.' });
			finishTool(responses[first], 'mark_reveal', { kind: 'full_answer' });
			finish(responses[await tutorAt(2)], '');
			const kept = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
			const card = parseQuestionnaireDefinition(kept.messages.at(-1).data?.questionnaire?.at(-1));
			assert.equal(card?.kind, 'reveal-consent', 'the reply is kept behind the See it card');
			await engine.submit(id, formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: ['see-it'] }]));
			finishTool(responses[await tutorAt(3)], 'mark_reveal', { kind: 'full_answer' });
			finish(responses[await tutorAt(4)], "I've explained the base case above.");
			const again = await tutorAt(5);
			assert.match(JSON.stringify(requests[again].at(-1)), /cannot see/, 'the tutor is told the learner cannot see the earlier reply');
			const explanation = 'Your answer named the whole list, so nothing got smaller. Set the first item aside and count the rest of the list, which is a shorter list of the same kind. Then add one for the item you set aside. An empty list counts as zero, and that is where it stops.';
			finish(responses[again], explanation);
			const settled = await until(() => engine.snapshot(id), (value) => value.submissions[1]?.outcome === 'completed');
			assert.ok(settled.messages.at(-1).text.startsWith(explanation), 'the learner gets the explanation, and not the pointer it replaced');
			assert.doesNotMatch(settled.messages.at(-1).text, /explained the base case above/);
			assert.equal((await tutorAt(5)), again, 'sent back once only');
			assert.deepEqual(lines, [{ event: 'socratink_see_it_floor', phase: 'sent_back', words: 7 },
				{ event: 'socratink_see_it_floor', phase: 'resent', words: 52, short: false }]);
		} finally { console.log = log; await engine.close(); await store.close(); }
	});
});

// Failure case (review of PR 732, 2026-12-28): the See it floor joined the rounds of a turn before it took out the tutor's hidden reasoning, so a think
// tag in one round hid the words of another. A full explanation was sent back, and the learner lost it for whatever the tutor wrote next.
test('after See it, hidden reasoning in one round does not send back the explanation in another', async () => {
	const { fixture, chunk, finish, finishTool, until } = await import('./durable-engine-fixture.mjs');
	const { openEngine } = await import('../src/server/durable/engine.ts');
	const { formatQuestionnaireAnswers, parseQuestionnaireDefinition } = await import('../src/questionnaire.ts');
	const explanation = 'Your answer named the whole list, so nothing got smaller. Set the first item aside and count the rest of the list, which is a shorter list of the same kind. Then add one for the item you set aside. An empty list counts as zero, and that is where it stops.';
	for (const [before, after] of [[explanation, '<think>I marked it. Nothing more to add.</think>'], [explanation, 'I marked it. Nothing more to add.</think>'],
		['<think>I should mark this first.', explanation]]) await fixture(async ({ requests, responses, options }) => {
		const store = await placed({});
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		const tutorAt = (count) => until(async () => requests.flatMap((messages, index) =>
			messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (found) => found.length >= count)
			.then((found) => found[count - 1]);
		try {
			const id = `${owner}:room-see-it-rounds`;
			await store.linkMap(id, home, curated.map.rooms[3].id);
			await engine.submit(id, 'A wrong answer.');
			const first = await tutorAt(1);
			chunk(responses[first], { content: 'Not quite. The answer is the rest of the list.' });
			finishTool(responses[first], 'mark_reveal', { kind: 'full_answer' });
			finish(responses[await tutorAt(2)], '');
			const kept = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
			const card = parseQuestionnaireDefinition(kept.messages.at(-1).data?.questionnaire?.at(-1));
			await engine.submit(id, formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: ['see-it'] }]));
			const third = await tutorAt(3);
			chunk(responses[third], { content: before });
			finishTool(responses[third], 'mark_reveal', { kind: 'full_answer' });
			finish(responses[await tutorAt(4)], after);
			const [settled] = await until(async () => [await engine.snapshot(id), JSON.stringify(requests).includes('cannot see any earlier reply')],
				([value, sentBack]) => sentBack || value.submissions[1]?.outcome === 'completed');
			assert.equal(JSON.stringify(requests).includes('cannot see any earlier reply'), false, `not sent back: ${before} | ${after}`);
			assert.ok(settled.messages.at(-1).text.startsWith(explanation), 'the learner keeps the explanation');
		} finally {
			for (const response of responses) if (!response.writableEnded) response.end();
			await engine.close(); await store.close();
		}
	});
});

// Astra's audit of PR 622 (2026-12-19), finding 3: the help a room reply gave was noted only after the grade of the
// answer before it, which can take seconds; in that gap a fresh chat could answer the same question as the learner's
// own. And a reply that Cancel stopped after showing words was never noted outside a later check.
test('help a room reply gave is noted before a slow grade of the answer before it, and a stopped reply that showed words is noted too', async () => {
	const { fixture, chunk, finish, until } = await import('./durable-engine-fixture.mjs');
	const { openEngine } = await import('../src/server/durable/engine.ts');
	const { createSqliteRoomLabStore } = await import('../src/server/room-lab-store.ts');
	await fixture(async ({ requests, responses, options }) => {
		const store = await placed({});
		const roomLab = createSqliteRoomLabStore(':memory:');
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, roomLab, keepAlive: () => {} });
		const grading = (messages) => messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content));
		const tutorAt = (count) => until(async () => requests.flatMap((messages, index) => grading(messages) ? [] : [index]), (found) => found.length >= count)
			.then((found) => found[count - 1]);
		const talk = async () => (await roomLab.read(owner, curated.id, roomId)).record.talk?.map((entry) => entry.by.split('/').at(-1)) ?? [];
		const roomId = curated.map.rooms[3].id;
		// The grade call and the note both come while the turn before is still closing, so the chat can be busy a moment longer.
		const submitNext = (id, text) => until(() => engine.submit(id, text)
			.catch((error) => { if (error.name !== 'DurableBusyError') throw error; }), Boolean);
		try {
			const id = `${owner}:room-noted`;
			await store.linkMap(id, home, roomId);
			const answer = await engine.submit(id, 'A wrong answer.');
			finish(responses[await tutorAt(1)], 'Not quite.');
			// The answer's grade call is held: its grade has not come back.
			await until(async () => requests.filter(grading).length, (count) => count >= 1);
			const hint = await submitNext(id, 'Can I get a hint?');
			finish(responses[await tutorAt(2)], 'Think about what gets smaller each time.');
			// The hint is help: the tutor is asked once to mark it, and ends with no text.
			finish(responses[await tutorAt(3)], '');
			await until(talk, (by) => by.includes(String(hint)));
			assert.ok(!(await store.checks(id, [owner])).some((check) => check.submissionId === String(answer)), 'noted while the grade before it was still out');
			const stopped = await submitNext(id, 'Another hint, please?');
			chunk(responses[await tutorAt(4)], { content: 'Look at the list you are given. ' });
			await until(() => engine.snapshot(id), (value) => value.messages.at(-1)?.text.includes('Look at the list'));
			await engine.abort(id, String(stopped));
			await until(talk, (by) => by.includes(String(stopped)));
		} finally {
			for (const response of responses) if (!response.writableEnded) response.end();
			await engine.close(); await store.close(); await roomLab.close();
		}
	});
});

// Astra's audit of PR 602 (2026-12-19): a short See it reply that says "The answer is ..." drew the mark-only correction
// first, so the floor never ran and the learner got that sentence and the next question; a short reply that ended on a
// card ended the turn before the floor; and the resent reply's words were counted from its last round only.
test('after See it, the floor runs before other corrections, on a card ending too, and counts the resent words across rounds', async () => {
	const { fixture, chunk, finish, finishTool, until } = await import('./durable-engine-fixture.mjs');
	const { openEngine } = await import('../src/server/durable/engine.ts');
	const { formatQuestionnaireAnswers, parseQuestionnaireDefinition } = await import('../src/questionnaire.ts');
	const explanation = 'Your answer named the whole list, so nothing got smaller. Set the first item aside and count the rest of the list, which is a shorter list of the same kind. Then add one for the item you set aside. An empty list counts as zero, and that is where it stops.';
	// Astra's recheck of PR 624: a card that failed (one choice) counted as the turn's one correction, so the floor never
	// ran and the pointer showed twice; and a resent reply ending on two tools in one round logged its line twice.
	for (const [ending, resent] of [['unmarked', 'mark'], ['card', 'mark'], ['invalid card', 'mark'], ['unmarked', 'mark and card']]) {
		await fixture(async ({ requests, responses, options }) => {
			const store = await placed({});
			const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
			const lines = [];
			const log = console.log;
			console.log = (line, ...rest) => { if (String(line).includes('socratink_see_it_floor')) lines.push(JSON.parse(line)); else log(line, ...rest); };
			const tutorAt = (count) => until(async () => requests.flatMap((messages, index) =>
				messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (found) => found.length >= count)
				.then((found) => found[count - 1]);
			try {
				const id = `${owner}:room-see-it-${ending.replace(' ', '-')}-${resent.replaceAll(' ', '-')}`;
				await store.linkMap(id, home, curated.map.rooms[3].id);
				await engine.submit(id, 'A wrong answer.');
				const first = await tutorAt(1);
				chunk(responses[first], { content: 'Not quite. The answer is the rest of the list.' });
				finishTool(responses[first], 'mark_reveal', { kind: 'full_answer' });
				finish(responses[await tutorAt(2)], '');
				const kept = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
				const card = parseQuestionnaireDefinition(kept.messages.at(-1).data?.questionnaire?.at(-1));
				await engine.submit(id, formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: ['see-it'] }]));
				const pressed = await tutorAt(3);
				if (ending === 'unmarked') finish(responses[pressed], 'The answer is in my explanation above.');
				else {
					chunk(responses[pressed], { content: 'See above.' });
					finishTool(responses[pressed], 'present_question', { prompt: 'Which list is simplest?', choices: ending === 'card' ? ['The empty list', 'A list of one'] : ['The empty list'] });
				}
				const again = await tutorAt(4);
				assert.match(JSON.stringify(requests[again].slice(-2)), /cannot see/, `${ending}: the tutor is sent back for the explanation`);
				// The resent reply writes its words, marks them, and ends on an empty round: its words still count.
				chunk(responses[again], { content: explanation });
				if (resent === 'mark') {
					finishTool(responses[again], 'mark_reveal', { kind: 'full_answer' });
					finish(responses[await tutorAt(5)], '');
				} else {
					chunk(responses[again], { tool_calls: [
						{ index: 0, id: 'mark', type: 'function', function: { name: 'mark_reveal', arguments: JSON.stringify({ kind: 'full_answer' }) } },
						{ index: 1, id: 'card', type: 'function', function: { name: 'present_question', arguments: JSON.stringify({ prompt: 'Which list is simplest?', choices: ['The empty list', 'A list of one'] }) } }] });
					chunk(responses[again], {}, 'tool_calls');
					responses[again].end('data: [DONE]\n\n');
				}
				const settled = await until(() => engine.snapshot(id), (value) => value.submissions[1]?.outcome === 'completed');
				const text = settled.messages.at(-1).text;
				assert.ok(text.startsWith(explanation), `${ending}: the explanation, and not the words it replaced: ${text.slice(0, 80)}`);
				assert.ok(!text.includes('See above'), `${ending}: the pointer does not show`);
				if (resent === 'mark') assert.equal(settled.messages.at(-1).data?.questionnaire, undefined, `${ending}: no card`);
				assert.deepEqual(lines.map(({ phase, words, short }) => [phase, phase === 'resent' ? words : undefined, short]),
					[['sent_back', undefined, undefined], ['resent', 52, false]], `${ending}, resent with ${resent}: one line each`);
			} finally { console.log = log; await engine.close(); await store.close(); }
		});
	}
});

// Prod practice walk (2026-12-19 00:38Z): Socratink shows the next written question under the reply, and the tutor is
// told to ask no question. It asked one anyway, on a card. The card took the question sentence and the scenario stayed
// in the reply's text, so the written question showed split in two. Code owns the written question: a card beside it
// is dropped, and the question shows once, whole, under the reply.
test('a card the tutor adds beside the written question Socratink shows is dropped, so the question shows once, whole', async () => {
	const { withoutCardBesideWrittenQuestion } = await import('../src/server/durable/projection.ts');
	const { withWrittenEnding } = await import('../src/learning/step.ts');
	const next = { question: 'A function finds a file by searching a folder and then each folder inside it. What is its base case?', keyIdeas: ['k'] };
	const step = { kind: 'room-start', roomTitle: 'Base case', question: 'Which list is simplest?', keyIdeas: ['k'], practice: true, next };
	// What present_question makes: a question with at least two choices.
	const card = (prompt) => ({ kind: 'question', submitLabel: 'Submit', items: [{ name: 'item', prompt, required: true, multiple: false,
		choices: [{ value: 'a', label: 'When the file is found' }, { value: 'b', label: 'After every folder' }] }] });
	const call = { id: 't1', name: 'present_question', state: 'done', input: {} };
	const reply = (text, prompt) => ({ role: 'assistant', submissionId: 'p1', text, tools: [call], data: { questionnaire: [card(prompt)] } });
	const snapshotOf = (message) => ({ revision: 1, submissions: [{ id: 'p1', outcome: 'completed', step }], messages: [{ role: 'user', submissionId: 'p1', text: 'A list of 100.' }, message] });

	const split = reply('No, that does not hold.\n\nA function finds a file by searching a folder and then each folder inside it.', 'What is its base case?');
	withoutCardBesideWrittenQuestion(snapshotOf(split), new Map());
	assert.equal(split.data.questionnaire, undefined, 'no card: the written question is the one question');
	assert.deepEqual(split.tools, [], 'nor the call that made it, which would show as a bare tool line');
	assert.equal(withWrittenEnding(split.text, step), `No, that does not hold.\n\n${next.question}`);

	// A card question that is not part of the written question goes, choices and all: it could not be answered.
	const other = reply('No, that does not hold.', 'Which of these is the base case?');
	withoutCardBesideWrittenQuestion(snapshotOf(other), new Map());
	assert.equal(withWrittenEnding(other.text, step), `No, that does not hold.\n\n${next.question}`);

	// A hint card the learner pressed, and a card on a turn with no written question, stay.
	const own = { role: 'assistant', submissionId: 'o1', text: 'What do you think?', tools: [call], data: { questionnaire: [card('Which one?')] } };
	withoutCardBesideWrittenQuestion({ revision: 1, submissions: [{ id: 'o1', outcome: 'completed', step: { kind: 'room-over', roomTitle: 'Base case' } }], messages: [own] }, new Map());
	assert.equal(own.data.questionnaire.length, 1);
	const hinted = { role: 'assistant', submissionId: 'h1', text: 'Think small.', data: { questionnaire: [card('Which one?')] } };
	withoutCardBesideWrittenQuestion({ revision: 1, submissions: [{ id: 'h1', outcome: 'completed', step: { kind: 'room-help', roomTitle: 'Base case', open: next } }], messages: [hinted] }, new Map([['h1', {}]]));
	assert.equal(hinted.data.questionnaire.length, 1);
});

// Failure case: the tutor teaches in the reply that should only ask for a guess, or the note hands it the page line before the learner wrote.
test('the notes for a guess on a page goal: the ask forbids teaching, the teach note quotes a try if there is one and teaches from the page, and none holds a key', () => {
	const [ask, teach] = [{ move: 'ask' }, { move: 'teach' }].map((move) => stepNote({ kind: 'room-guess', ...move }));
	assert.match(ask, /Do not teach or explain in this reply/);
	assert.match(ask, /one-line guess at the answer/);
	// Failure case: "a guess at their goal" made the tutor ask what the learner wants from the session (55 of 90 asks in runs 51752609759 to 51833212536).
	for (const note of [ask, teach]) assert.doesNotMatch(note, /guess at their goal/);
	assert.match(ask, /not about what they want from the session/);
	assert.match(ask, /Give no clue, no example and no choices, do not quote or point to the page/);
	assert.match(teach, /If their message holds a try, quote one short phrase of it/);
	assert.match(teach, /never call a wrong guess right/);
	assert.match(teach, /teach the idea in a few sentences, from the page they added, as an explanation that you mark\. Do not ask for another guess/);
	for (const note of [ask, teach]) {
		assert.doesNotMatch(note, /re-check|key idea|right answer/);
		assert.match(note, /Show no question card|show no question card/);
		assert.match(note, /Never mention this note\.$/);
	}
});
