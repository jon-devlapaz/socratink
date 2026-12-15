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
		const opening = await roomOpening(store, id);
		assert.equal('keyIdeas' in opening, false, 'the learner never sees the key ideas');
		assert.ok(!JSON.stringify(opening).includes('99 false positives'));
	} finally { await store.close(); }
});

test('a due room opens on the question Home showed, and the first message is graded as the unaided answer', async (t) => {
	const { judgeSubmission } = await import('../src/server/skill-map-judge.ts');
	const { dueCheckStep } = await import('../src/server/due-check.ts');
	const store = await studied(await placed({ 'base-case': { result: 'dontKnow' } }), 'base-case');
	t.after(() => store.close());
	const id = `${owner}:due-asked`;
	await store.linkMap(id, home, 'base-case');
	const now = new Date('2026-12-07T20:00:00Z');
	const step = await dueCheckStep(store, id, now);
	assert.equal(step.kind, 'due-check');
	assert.match(step.question, /^Can you .+\?$/u);
	const opening = await conversationOpening(store, id, { now: () => now });
	assert.deepEqual(opening, { move: 'due', roomTitle: step.title, question: step.question }, 'the screen shows the question, never a key');
	const note = stepNote(step);
	assert.ok(note.includes(`"${step.question}"`), 'the tutor knows what the screen asked');
	assert.match(note, /answer to that question/);
	assert.doesNotMatch(note, /Make this reply one unaided question/, 'the tutor does not ask a second question first');
	const snapshot = { submissions: [{ id: 'answer', text: 'It stops when the count reaches zero.', outcome: 'completed', step }], messages: [] };
	const prompts = [];
	const complete = async (prompt) => {
		prompts.push(prompt);
		return JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	};
	assert.deepEqual(await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: 'answer', now }), { grade: 'recorded' });
	assert.equal(prompts.length, 1);
	assert.ok(prompts[0].includes(step.question), 'graded against the question the screen showed');
	assert.match(prompts[0], /roomId: must be "base-case"/, 'graded on the due room only');
	// Failure case (engine audit, 2026-12-14): the due question is the room's goal put as a question, but the grader's
	// key was every key idea of the room's authored questions. A learner cannot give "1 in 200, or 0.5%" or
	// "about 45 sick people" to a question that states no numbers, so a right answer could not hold the key.
	assert.ok(prompts[0].includes(`- ${step.canDo}`), 'the key is the room\'s goal, which is what the question asks');
	for (const idea of curatedAtHome(home).checks.get('base-case').flatMap((check) => check.keyIdeas)) {
		assert.ok(!prompts[0].includes(idea), `not "${idea}", the key to an authored question the screen never asked`);
	}
	const [check] = (await store.checks(id, [owner])).filter((entry) => entry.kind !== 'placement');
	assert.equal(check.roomId, 'base-case');
	assert.equal(check.aided, false, 'nothing above the question helped');
	assert.equal(check.seenHelp, false);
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
		assert.deepEqual(await roomNextStep(store, id, afterSeeIt, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: third, next: last });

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
			assert.equal(writtenEnding(help), undefined, 'Socratink shows no new question under a hint');
			// The question is still open after the help: the next message answers it.
			const after = { submissions: [...state.submissions, { id: '2', outcome: 'completed', step: help }],
				messages: [...state.messages, { role: 'user', submissionId: '2', text }, { role: 'assistant', submissionId: '2', text: 'A clue.' }] };
			assert.deepEqual(await roomNextStep(store, id, after, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: second, next: third });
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
	} finally { await store.close?.(); }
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
		assert.deepEqual(end, { kind: 'room-next', roomTitle: start.roomTitle, open: last });
		assert.match(stepNote(end), /Ask no new question\. Socratink ends the room under your reply/);
		const done = { submissions: [...onLast.submissions, { id: '4', outcome: 'completed', step: end }], messages: state.messages };
		assert.equal(await roomNextStep(store, id, done, { text: 'An answer.' }), undefined, 'after the last written question the room has none open');
		assert.equal(await roomNextStep(store, id, { submissions: [{ id: '1', outcome: 'failed', step: start }], messages: [] }, { text: 'An answer.' }), undefined,
			'a reply that failed asked nothing');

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
