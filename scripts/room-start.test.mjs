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
/** The last written question of a sitting names itself as the one more check after a miss (step.ts askedAgain). */
const askedOnceMore = (asked) => ({ ...asked, onMiss: { question: asked.question, keyIdeas: asked.keyIdeas } });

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
		assert.deepEqual(step, { kind: 'due-check', roomId: 'base-case', title: 'Base case', canDo: step.canDo, question: expected.prompt, keyIdeas: expected.keyIdeas, later,
			onMiss: { question: written.at(-2).prompt, keyIdeas: written.at(-2).keyIdeas } },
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
		assert.deepEqual(await roomNextStep(store, id, afterSeeIt, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: askedOnceMore(third) },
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
			assert.deepEqual(await roomNextStep(store, id, after, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third });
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
		for (const text of ['Wait, what do you mean by a frame? Can you explain that word first?', 'Sorry, what does "unfinished call" mean? Is that the same as a loop?', 'ok thanks', 'Can you explain that again?']) {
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
				{ kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third });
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
		assert.deepEqual(next, { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third });
		const note = stepNote(next);
		assert.ok(note.includes(second.question) && note.includes(`word for word: "${third.question}"`));
		for (const idea of second.keyIdeas) assert.ok(note.includes(idea), `the tutor judges against "${idea}"`);
		for (const idea of third.keyIdeas) assert.ok(!note.includes(idea), 'the key to the next question stays out of the note that asks it');
		assert.match(note, /quote only what they wrote/);
		// A hint keeps the question open for their next answer. "I don't know" gives it up: the tutor explains and the next one shows.
		assert.deepEqual(await roomNextStep(store, id, state, { text: 'A hint, please.', cardHelp: { kind: 'hint' } }), { kind: 'room-help', roomTitle: start.roomTitle, open: second });
		assert.deepEqual(await roomNextStep(store, id, state, { text: 'I don\'t know' }), { ...next, noAttempt: true });
		const afterHint = { submissions: [...state.submissions, { id: '2', outcome: 'completed' }], messages: state.messages };
		assert.deepEqual(await roomNextStep(store, id, afterHint, { text: 'An answer.' }), next, 'a hint leaves the written question open');
		// The room ends when its written questions are used (Jon's card, 2026-12-15): the last one has nothing after it.
		const onThird = { kind: 'room-next', roomTitle: start.roomTitle, open: third, next: last };
		const onLast = { submissions: [...state.submissions, { id: '2', outcome: 'completed', step: next }, { id: '3', outcome: 'completed', step: onThird }], messages: state.messages };
		const end = await roomNextStep(store, id, onLast, { text: 'An answer.' });
		assert.deepEqual(end, { kind: 'room-next', roomTitle: start.roomTitle, open: askedOnceMore(last) });
		assert.match(stepNote(end), /Ask no new question\. Socratink ends the room under your reply/);
		const done = { submissions: [...onLast.submissions, { id: '4', outcome: 'completed', step: end }], messages: state.messages };
		assert.equal(await roomNextStep(store, id, done, { text: 'An answer.' }), undefined, 'after the last written question the room has none open');
		// A reply that failed, or that Cancel stopped, asked nothing: the written question the learner answered is still on
		// screen and still open, so their next answer is told to the tutor and graded on it (audit, 2026-12-15).
		for (const outcome of ['failed', 'aborted']) {
			const lost = { submissions: [...state.submissions, { id: '2', outcome, step: next }], messages: state.messages };
			assert.deepEqual(await roomNextStep(store, id, lost, { text: 'An answer.' }), next, `a reply that ${outcome} leaves the answered question open`);
			assert.deepEqual(await roomNextStep(store, id, { submissions: [{ id: '1', outcome, step: start }], messages: [] }, { text: 'An answer.' }),
				{ kind: 'room-next', roomTitle: start.roomTitle, open: { question: start.question, keyIdeas: start.keyIdeas }, next: second },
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

// Audit, 2026-12-16: the later check's one answer is the answer that is measured. Its reply went on "from there in this
// room", so a Socratic chat opened on it; and a first message that was no answer, or a reply that failed, left the real
// answer on turn 2 with no step, no key and no `later` mark, so the next later check asked the same question as unseen.
test('a later check ends under the reply to its answer, and a first message that is not an answer keeps its question open', async (t) => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { dueCheckStep } = await import('../src/server/due-check.ts');
	const { dueOpeningStep, roomNextStep } = await import('../src/server/room-start.ts');
	const { writtenEnding } = await import('../src/learning/step.ts');
	const held = curated.checks.get('base-case').at(-1);
	const done = /^This room is done for now\./u;
	const complete = (prompts) => async (prompt) => {
		prompts.push(prompt);
		return JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	};
	const now = new Date('2026-12-07T20:00:00Z');
	const open = async (name) => {
		const store = await studied(await placed({ 'base-case': { result: 'dontKnow' } }), 'base-case');
		t.after(() => store.close());
		const id = `${owner}:${name}`;
		await store.linkMap(id, home, 'base-case');
		return { store, id, due: await dueCheckStep(store, id, now) };
	};
	const stored = async (store, id) => (await store.checks(id, [owner])).filter((entry) => entry.kind !== 'placement');
	const practice = curated.checks.get('base-case').at(-2);
	const question = { question: held.prompt, keyIdeas: held.keyIdeas, later: 0, onMiss: { question: practice.prompt, keyIdeas: practice.keyIdeas } };

	// An answer: the reply gives feedback, asks nothing, and code ends the check under it.
	const { store, id, due } = await open('later-help');
	assert.equal(dueOpeningStep(due, { text: 'No, it moves away from zero.' }), due, 'an answer is an answer');
	assert.equal(dueOpeningStep(due, { text: 'I don\'t know' }), due, '"I don\'t know" gives the question up: it is graded');
	assert.match(writtenEnding(due), done, 'code ends the check under the reply');
	const note = stepNote(due);
	assert.match(note, /Ask no new question/);
	assert.doesNotMatch(note, /go on from there in this room/, 'no chat opens on the one answer that is measured');
	assert.equal(await roomNextStep(store, id, { submissions: [{ id: '1', outcome: 'completed', step: due }], messages: [] }, { text: 'And then?' }), undefined,
		'after its reply the check holds no open question');

	// A question of the learner's own first: the written question stays open and shows again; nothing is graded.
	const help = dueOpeningStep(due, { text: 'What does protect mean here?' });
	assert.deepEqual(help, { kind: 'room-help', roomTitle: 'Base case', open: question, due });
	assert.equal(writtenEnding(help), held.prompt, 'the same question shows again under the reply');
	assert.deepEqual(await conversationOpening(store, id, { snapshot: async () => ({ submissions: [{ step: help }] }) }),
		{ move: 'due', roomTitle: 'Base case', question: held.prompt }, 'the screen still opens on the check');
	const asked = { id: '1', text: 'What does protect mean here?', outcome: 'completed', step: help };
	const reply = { role: 'assistant', submissionId: '1', text: 'It means the check stops every call chain.' };
	const next = await roomNextStep(store, id, { submissions: [asked], messages: [reply] }, { text: 'No, it moves away from zero.' });
	assert.deepEqual(next, { kind: 'room-next', roomTitle: 'Base case', open: question }, 'the answer on turn 2 answers the later question, with no question after it');
	assert.match(writtenEnding(next), done);
	const snapshot = { submissions: [asked, { id: '2', text: 'No, it moves away from zero.', outcome: 'completed', step: next }], messages: [reply] };
	const prompts = [];
	const judge = (submissionId) => judgeSubmission({ store, complete: complete(prompts), conversationId: id, snapshot, submissionId, now });
	assert.deepEqual(await judge('1'), { grade: 'skipped' });
	assert.deepEqual(await judge('2'), { grade: 'recorded' });
	assert.equal(prompts.length, 1);
	assert.ok(prompts[0].includes(held.prompt));
	for (const idea of held.keyIdeas) assert.ok(prompts[0].includes(`- ${idea}`), `graded on "${idea}"`);
	const [check] = await stored(store, id);
	assert.equal(check.later, 0, 'the answer on turn 2 is stored as this later check');
	assert.equal(check.seenHelp, true, 'an answer after a help turn is not the learner\'s own');
	const after = `${owner}:later-after`;
	await store.linkMap(after, home, 'base-case');
	assert.equal((await dueCheckStep(store, after, new Date('2026-12-14T20:00:00Z'))).later, 1, 'so the next later check moves on');

	// A reply that failed asked nothing new: the same question stays open, and a retry with nothing shown is the learner's own.
	const failed = await open('later-failed');
	const lost = { id: '1', text: 'No, it moves away from zero.', outcome: 'failed', step: failed.due };
	const retry = await roomNextStep(failed.store, failed.id, { submissions: [lost], messages: [] }, { text: 'No, it moves away from zero.' });
	assert.deepEqual(retry, { kind: 'room-next', roomTitle: 'Base case', open: question });
	assert.deepEqual(await judgeSubmission({ store: failed.store, complete: complete([]), conversationId: failed.id, submissionId: '2', now,
		snapshot: { submissions: [lost, { id: '2', text: lost.text, outcome: 'completed', step: retry }], messages: [] } }), { grade: 'recorded' });
	const [again] = await stored(failed.store, failed.id);
	assert.deepEqual([again.later, again.seenHelp], [0, false]);

	// A reply kept behind a See it card: See it shows the explanation and ends the check.
	const card = { kind: 'reveal-consent', submitLabel: 'Continue', items: [{ name: 'item', prompt: 'See the answer?', required: true, multiple: false,
		choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }] };
	const kept = { submissions: [{ id: '1', outcome: 'completed', step: due }], messages: [{ role: 'assistant', submissionId: '1', text: '', data: { questionnaire: [card] } }] };
	const seeIt = await roomNextStep(store, id, kept, { text: 'Questionnaire answers:\n- See the answer?: See it', seeIt: true });
	assert.deepEqual(seeIt, { kind: 'room-next', roomTitle: 'Base case', open: question, seeIt: true });
	assert.match(writtenEnding(seeIt), done);
});

// PEDAGOGY.md rule 6: after a failed check, teach and check again in the same sitting. Before this the last question of a
// sitting and a later check ended the room on a miss. The grade is in the turn before the reply (engine.ts gradeAhead).
test('a miss gets one more check: the sitting\'s last question shows once more, a later check asks a sitting question, and the retry is practice', async () => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { roomNextStep } = await import('../src/server/room-start.ts');
	const { dueCheckStep } = await import('../src/server/due-check.ts');
	const { askedAgain, openFixedQuestion, writtenEnding, withWrittenEnding } = await import('../src/learning/step.ts');
	const done = /^This room is done for now\./u;
	const roomId = curated.map.rooms[3].id;
	const fixed = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));
	const [, second, last] = fixed;
	const id = `${owner}:room-1`;
	const store = await placed({});
	try {
		const start = await begin(store, roomId);
		const onSecond = { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: last };
		const before = [{ id: '1', outcome: 'completed', step: start }, { id: '2', outcome: 'completed', step: onSecond }];
		const onLast = await roomNextStep(store, id, { submissions: before, messages: [] }, { text: 'It never stops, I think.' });
		assert.deepEqual(onLast, { kind: 'room-next', roomTitle: start.roomTitle, open: askedOnceMore(last) });
		const at = (graded, step = onLast) => ({ submissions: [...before, { id: '3', outcome: 'completed', step, ...(graded ? { graded } : {}) }], messages: [] });

		// A right answer, and an answer whose grade was not ready before the reply, end the room as before.
		for (const graded of ['correct', undefined]) {
			assert.match(writtenEnding(onLast, graded), done, String(graded));
			assert.equal(openFixedQuestion(at(graded)), undefined, String(graded));
		}
		assert.match(stepNote(onLast, { result: 'correct' }), /Socratink ends the room under your reply/);

		// A miss: the same question shows once more under the reply, and the note says so.
		for (const graded of ['wrong', 'partial']) {
			assert.equal(writtenEnding(onLast, graded), last.question, graded);
			assert.equal(withWrittenEnding('Not yet. Here is why.', onLast, graded), `Not yet. Here is why.\n\n${last.question}`);
			assert.deepEqual(openFixedQuestion(at(graded)), { ...last, retry: true }, graded);
			const note = stepNote(onLast, { result: graded });
			assert.match(note, /Explain in a few sentences what a right answer holds\. Socratink then shows the same written question once more under your reply, for practice/u, note);
			assert.doesNotMatch(note, /Socratink ends the room/u);
		}
		// A miss in the middle of a sitting goes on to the next written question (rule 3: a different question).
		assert.equal(writtenEnding(onSecond, 'wrong'), last.question);
		assert.equal(askedAgain(onSecond, 'wrong'), undefined);

		// The answer to that one more check ends the room, whatever its grade, and is stored as helped.
		const retry = await roomNextStep(store, id, at('wrong'), { text: 'n skips past 0, so the calls never stop.' });
		assert.deepEqual(retry, { kind: 'room-next', roomTitle: start.roomTitle, open: { ...last, retry: true } });
		for (const graded of ['wrong', 'correct', undefined]) assert.match(writtenEnding(retry, graded), done, `retry ${graded}`);
		assert.match(stepNote(retry, { result: 'wrong' }), /Socratink ends the room under your reply/);
		const complete = async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' });
		const snapshot = { revision: 1, submissions: [...at('wrong').submissions.map((entry) => ({ text: 'An answer.', ...entry })),
			{ id: '4', text: 'n skips past 0, so the calls never stop.', outcome: 'completed', step: retry }],
			messages: ['1', '2', '3', '4'].flatMap((submissionId) => [{ role: 'user', submissionId, text: 'An answer.' },
				{ role: 'assistant', submissionId, text: submissionId === '3' ? `No. ${last.question}` : 'Yes.' }]) };
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: '4' }), { grade: 'recorded' });
		const check = (await store.checks(id, [owner])).find((entry) => entry.submissionId === '4');
		assert.deepEqual([check.result, check.seenHelp, check.later], ['correct', true, undefined], 'practice: right, helped, not a later check');
		const own = deriveMap(curated.map, await store.mapChecks(home, [owner]), []).rooms.find((entry) => entry.id === roomId).toClear.steps
			.filter(({ step }) => step === 'own' || step === 'recall').map((entry) => entry.done);
		assert.deepEqual(own, [false, false], 'a right retry gives no credit for the learner\'s own work');
		assert.equal(mapView(curated.map, await store.mapChecks(home, [owner])).rooms.find((entry) => entry.id === roomId).marks.at(-1), 'helped', 'and the map marks it "with help"');

		// "I don't know" on the last question is a miss that code knows with no grade. A press of See it is one when the kept answer was graded a miss.
		const gaveUp = await roomNextStep(store, id, { submissions: before, messages: [] }, { text: 'I don\'t know' });
		assert.equal(writtenEnding(gaveUp), last.question);
		const card = { kind: 'reveal-consent', submitLabel: 'Continue', items: [{ name: 'item', prompt: 'See the answer?', required: true, multiple: false,
			choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }] };
		for (const [graded, ending] of [['wrong', last.question], [undefined, undefined]]) {
			const kept = { submissions: at(graded).submissions, messages: [{ role: 'assistant', submissionId: '3', text: '', data: { questionnaire: [card] } }] };
			const seeIt = await roomNextStep(store, id, kept, { text: 'Questionnaire answers:\n- See the answer?: See it', seeIt: true });
			assert.equal(seeIt.missed, graded ? true : undefined);
			if (ending) assert.equal(writtenEnding(seeIt), ending); else assert.match(writtenEnding(seeIt), done);
		}
	} finally { await store.close(); }

	// A later check: a miss asks the room's last question of the sitting for practice. The held-back questions stay unseen.
	const later = await studied(await placed({ 'base-case': { result: 'dontKnow' } }), 'base-case');
	try {
		const dueId = `${owner}:later-miss`;
		await later.linkMap(dueId, home, 'base-case');
		const now = new Date('2026-12-07T20:00:00Z');
		const due = await dueCheckStep(later, dueId, now);
		const written = curated.checks.get('base-case');
		const practice = { question: written.at(-2).prompt, keyIdeas: written.at(-2).keyIdeas };
		assert.match(writtenEnding(due, 'correct'), done);
		assert.equal(writtenEnding(due, 'wrong'), practice.question);
		assert.ok(stepNote(due, { result: 'wrong' }).includes(`one more written question, word for word: "${practice.question}"`));
		const missed = { id: '1', text: 'Yes, it protects it.', outcome: 'completed', step: due, graded: 'wrong' };
		const retry = await roomNextStep(later, dueId, { submissions: [missed], messages: [] }, { text: 'An empty folder: it answers without calling itself.' });
		assert.deepEqual(retry, { kind: 'room-next', roomTitle: 'Base case', open: { ...practice, retry: true } });
		assert.match(writtenEnding(retry, 'wrong'), done);
		const complete = async () => JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
		const snapshot = { revision: 1, submissions: [missed, { id: '2', text: 'An empty folder: it answers without calling itself.', outcome: 'completed', step: retry }],
			messages: [{ role: 'user', submissionId: '1', text: missed.text }, { role: 'assistant', submissionId: '1', text: `No. ${practice.question}` },
				{ role: 'user', submissionId: '2', text: 'An empty folder.' }, { role: 'assistant', submissionId: '2', text: 'Yes.' }] };
		// The later answer's own grade came late in this case: it is counted as a miss that got no second check only when none was asked.
		assert.deepEqual(await judgeSubmission({ store: later, complete: async () => JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
			conversationId: dueId, snapshot: { ...snapshot, submissions: [{ ...missed, graded: undefined }] }, submissionId: '1', now }), { grade: 'recorded', again: 'no-grade' });
		assert.deepEqual(await judgeSubmission({ store: later, complete, conversationId: dueId, snapshot, submissionId: '2', now }), { grade: 'recorded' });
		const stored = (await later.checks(dueId, [owner])).filter((entry) => entry.kind !== 'placement');
		assert.deepEqual(stored.map((entry) => [entry.submissionId, entry.result, entry.later, entry.seenHelp]), [['1', 'wrong', 0, false], ['2', 'correct', undefined, true]],
			'only the first answer is the later check; the practice answer is helped and carries no later number');
	} finally { await later.close(); }
});
