import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { checkQuestion, endingCheck, footLine, lastAnswerOf, mapView, markOf } from '../src/learning/skill-map-view.ts';
import { writtenEnding } from '../src/learning/step.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { conversationOpening, dueAnswerOrHelp, roomNextStep, roomOpeningStep, shownQuestion } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { fakeModel, pageGoal, pageLine, pageMap, pageSnapshot, sentinel } from './page-room-fixture.mjs';

// Failure case: a day after the learner explained a goal from their own page, Home and the room ask other words than the
// ones they answered, the answer is graded against the goal words and not the page line, or the check counts twice.
const owner = 'learner-page';
const home = `${owner}:one`;
const question = explainQuestion(pageGoal);
const answer = 'Water crosses toward the saltier side, which is inside the cell, so it swells.';
const at = (hours) => new Date(Date.UTC(2026, 11, 1, 9) + hours * 3_600_000);
/** An hour past the day after the explain answer. */
const nextDay = at(25);
const dueStep = (later) => ({ kind: 'due-check', roomId: 'page-1', title: pageGoal, canDo: pageGoal, question, keyIdeas: [pageLine], later });

/** The map at `mapHome`, with one right answer on `roomId` at hour 0. `helped`: as the app stores the first answer to a page room. */
async function answered({ mapHome = home, map = pageMap(), roomId = 'page-1', helped = false } = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(mapHome, map, at(0));
	await store.recordCheck(mapHome, { roomId, kind: 'explain', unprompted: !helped, aided: helped, seenHelp: helped, result: 'correct', response: 'free',
		submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: at(0).toISOString() });
	return store;
}
/** Opens a visit to the room as the app does and gives its step. */
async function visitStep(store, id, now = nextDay, { mapHome = home, roomId = 'page-1' } = {}) {
	assert.deepEqual(await openVisit(store, id, mapHome, roomId, now), { linked: true, mode: 'due' });
	return dueCheckStep(store, id, now);
}
const judge = (store, model, conversationId, snapshot, submissionId, now = nextDay) =>
	judgeSubmission({ store, complete: model.complete, conversationId, snapshot, submissionId, now });
/** A grader that skips every message. */
const skips = () => fakeModel({ grade: '{"skip": true}' });
const answerTurn = (step, text = answer) => ({ text, step, reply: 'Yes, that is it.' });
const holdsKey = (value) => JSON.stringify(value).includes(sentinel);
function assertKeyed(model) {
	assert.equal(model.prompts.length, 1);
	assert.equal(model.prompts[0].split('\n').filter((line) => line === `- ${pageLine}`).length, 1, 'the page line is the key');
}

describe('the later check of a room from the learner\'s page', () => {
	it('a due page room asks its stored question and holds the line as key', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		assert.deepEqual(step, dueStep(0));
		assert.deepEqual(await judge(store, fakeModel(), visit, pageSnapshot(answerTurn(step)), '1'), { grade: 'recorded' });
		assert.deepEqual(await visitStep(store, `${owner}:later-2`, at(24 * 60)), dueStep(1));
	});

	it('Home and the room show the same words, and never the key', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		const rows = await store.listMaps([owner], nextDay.getTime());
		assert.equal(rows.length, 1);
		assert.deepEqual(rows[0].due.map((room) => [room.id, room.question]), [['page-1', question]]);
		const opening = await conversationOpening(store, visit, { now: () => nextDay });
		assert.deepEqual(opening, { move: 'due', roomTitle: pageGoal, question, mode: 'due' });
		// The engine refuses a first message when these words differ from the ones on the screen (openingStep).
		assert.equal(shownQuestion(step), opening.question);
		assert.equal(holdsKey(step), true);
		assert.equal(holdsKey(rows), false);
		assert.equal(holdsKey(opening), false);
	});

	it('Home\'s card asks the stored question before the check opens, and again after it, never the key', async () => {
		const store = await answered({ helped: true });
		const row = async (now) => {
			const rows = await store.listMaps([owner], now.getTime());
			assert.equal(holdsKey(rows), false);
			assert.deepEqual([rows.length, rows[0].due, rows[0].start], [1, [], undefined]);
			return rows[0];
		};
		const early = await row(at(5));
		assert.deepEqual(early.next, { id: 'page-1', title: pageGoal, canDo: pageGoal, here: true, checkAt: at(24).toISOString(), question });
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		assert.deepEqual(await judge(store, fakeModel(), visit, pageSnapshot(answerTurn(step)), '1'), { grade: 'recorded' });
		const again = await row(at(26));
		assert.equal(again.next.question, question);
		assert.ok(Date.parse(again.next.checkAt) > at(26).getTime(), 'another check is to come');
		assert.equal(again.next.earned, 'Right on your own. 2 more checks like this clear this room.');
	});

	it('a pass then a give-up: the help line is back, Home says nothing was earned, and the next check is a day on', async () => {
		const store = await answered({ helped: true });
		for (const [id, now, text] of [['later', nextDay, answer], ['later-2', at(50), 'just tell me']]) {
			const visit = `${owner}:${id}`;
			const step = await visitStep(store, visit, now);
			assert.deepEqual(await judge(store, fakeModel(), visit, pageSnapshot(answerTurn(step, text)), '1', now), { grade: 'recorded' });
			const [room] = mapView(pageMap(), await store.mapChecks(home, [owner])).rooms;
			assert.equal(room.helped, id === 'later-2');
			assert.equal(room.toClear.answersLeft, 2);
		}
		const [row] = await store.listMaps([owner], at(51).getTime());
		assert.deepEqual([row.next.earned, row.next.checkAt], [undefined, at(74).toISOString()]);
	});

	// Failure case: Home said "Right on your own" an hour after a miss, because the miss was given in a visit opened before
	// the one that passed, and the last answer was read in the order visits were opened.
	it('a miss in a visit opened before the one that passed is the latest answer, on Home and in both chats', async () => {
		const store = await answered({ helped: true });
		const [first, second] = [`${owner}:first`, `${owner}:second`];
		await visitStep(store, first, at(25));
		await visitStep(store, second, at(26));
		const reply = async (visit, now, text, model) => assert.deepEqual(await judge(store, model, visit,
			pageSnapshot(answerTurn(await dueCheckStep(store, visit, now), text)), '1', now), { grade: 'recorded' });
		const earned = async (now) => (await store.listMaps([owner], now.getTime()))[0].next.earned;
		const ending = async (chat) => {
			const checks = await store.mapChecks(home, [owner]);
			return endingCheck({ ...mapView(pageMap(), checks, 'page-1'), lastAnswer: lastAnswerOf(checks, chat, home) }, chat, true).earned;
		};
		const words = 'Right on your own. 2 more checks like this clear this room.';
		await reply(second, at(26), answer, fakeModel());
		assert.deepEqual([await earned(at(27)), await ending(second)], [words, words]);
		await reply(first, at(52), 'Water leaves the cell.', fakeModel({ grade: { result: 'wrong' } }));
		const checks = await store.mapChecks(home, [owner]);
		assert.deepEqual(checks.map((check) => check.at), [0, 52, 26].map((hours) => at(hours).toISOString()), 'stored in the order of their visits');
		assert.equal(await earned(at(53)), undefined, 'nothing earned after a miss');
		const [room] = mapView(pageMap(), checks).rooms;
		assert.deepEqual([room.marks, room.helped], [['first', 'own', 'notYet'], false]);
		assert.deepEqual([await ending(first), await ending(second)], [undefined, undefined]);
		assert.deepEqual(lastAnswerOf(checks, first, home), { roomId: 'page-1', submissionId: '1' });
		assert.equal(lastAnswerOf(checks, second, home), undefined, 'the miss came after it');
		// Each answer keeps its own mark at its foot.
		assert.deepEqual(checks.map((check) => footLine(pageMap(), checks, check.submissionId, at(53).getTime()).split('.')[0]),
			['First answer saved', 'Last answer: not there yet', 'Last answer: on your own']);
	});

	it('a page room with no stored check lists no question, for its owner or for a guest who signed in', async () => {
		for (const id of [home, 'guest-page:one']) {
			const store = createSqliteSkillMapStore(':memory:');
			await store.saveMap(id, pageMap(), at(0));
			const [row] = await store.listMaps([owner, 'guest-page'], at(5).getTime());
			assert.deepEqual([row.start, row.next], Array(2).fill({ id: 'page-1', title: pageGoal, canDo: pageGoal }));
			assert.equal(holdsKey(row), false);
		}
	});

	it('practice before the check rehearses the question the check asks, and keeps it after a reload', async () => {
		const store = await answered();
		const practice = `${owner}:practice`;
		assert.deepEqual(await openVisit(store, practice, home, 'page-1', at(5)), { linked: true, mode: 'practice' });
		const opening = await conversationOpening(store, practice, { now: () => at(5) });
		assert.deepEqual(opening, { roomTitle: pageGoal, canDo: pageGoal, move: 'ask', question, page: true, mode: 'practice' });
		assert.equal(opening.question, (await visitStep(store, `${owner}:later`)).question);
		// Once a message is sent the stored step says what opened the visit, after the check time too.
		for (const text of [answer, 'can I have a hint?']) {
			const step = await roomOpeningStep(store, practice, { text });
			const reloaded = await conversationOpening(store, practice, { now: () => nextDay, snapshot: async () => pageSnapshot({ text, step, reply: 'Yes.' }) });
			assert.deepEqual(reloaded, opening, text);
			assert.equal(holdsKey(reloaded), false);
		}
	});

	it('the later answer is graded against the line and ends the check', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		const model = fakeModel();
		assert.deepEqual(await judge(store, model, visit, pageSnapshot(answerTurn(step)), '1'), { grade: 'recorded' });
		assertKeyed(model);
		assert.ok(model.prompts[0].includes(question));
		const [check, ...more] = await store.checks(visit, [owner]);
		assert.deepEqual([check.roomId, check.later, check.result, markOf(check, false), more.length], ['page-1', 0, 'correct', 'own', 0]);
		assert.equal(writtenEnding(step), roomDoneLine);
	});

	it('I don\'t know on the later check is a miss, and ends it', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		assert.deepEqual(await judge(store, fakeModel(), visit, pageSnapshot(answerTurn(step, 'I don\'t know')), '1'), { grade: 'recorded' });
		const [check] = await store.checks(visit, [owner]);
		assert.deepEqual([check.roomId, check.later, check.result, check.dontKnow], ['page-1', 0, 'wrong', true]);
		assert.equal(writtenEnding(step), roomDoneLine);
	});

	/** The stored facts of a give-up: the check it answers, what it was, and whether it says it had help. */
	const facts = (check) => [check.roomId, check.later, check.result, check.dontKnow, check.unprompted, check.aided, check.seenHelp, markOf(check, false)];
	const toldFacts = ['page-1', 0, 'wrong', true, false, true, true, 'notYetHelped'];
	const unhelpedFacts = ['page-1', 0, 'wrong', true, false, false, false, 'notYet'];

	it('just tell me on the later check is stored not known, with help, and ends it', async () => {
		for (const text of ['just tell me', 'just tell me the answer', 'tell me the answer']) {
			const store = await answered();
			const visit = `${owner}:later`;
			const step = dueAnswerOrHelp(await visitStep(store, visit), { text });
			assert.deepEqual(step, dueStep(0), text);
			const model = fakeModel();
			assert.deepEqual(await judge(store, model, visit, pageSnapshot(answerTurn(step, text)), '1'), { grade: 'recorded' }, text);
			assert.equal(model.prompts.length, 0, 'code knows a plain request, with no model call');
			assert.deepEqual((await store.checks(visit, [owner])).map(facts), [toldFacts], text);
			assert.equal(writtenEnding(step), roomDoneLine);
		}
	});

	it('a later check given up leaves Home and comes back a day later', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		await judge(store, fakeModel(), visit, pageSnapshot(answerTurn(step, 'just tell me')), '1');
		const [row] = await store.listMaps([owner], at(26).getTime());
		assert.deepEqual([row.due, row.next?.checkAt], [[], at(49).toISOString()]);
		assert.deepEqual(await visitStep(store, `${owner}:later-2`, at(50)), dueStep(1));
	});

	it('a give-up the grader skips is stored too, with help only when they asked to be told', async () => {
		for (const [text, expected] of [['idk man', unhelpedFacts], ['I don\'t know', unhelpedFacts],
			['tell me', toldFacts], ['give me the answer', toldFacts], ['just tell me please', toldFacts]]) {
			const store = await answered();
			const visit = `${owner}:later`;
			const step = await visitStep(store, visit);
			assert.deepEqual(await judge(store, skips(), visit, pageSnapshot(answerTurn(step, text)), '1'), { grade: 'recorded' }, text);
			assert.deepEqual((await store.checks(visit, [owner])).map(facts), [expected], text);
		}
	});

	it('a give-up after a hint on the later check is stored with help', async () => {
		for (const text of ['idk man', 'just tell me']) {
			const store = await answered();
			const visit = `${owner}:later`;
			const asksHint = { text: 'can I have a hint?' };
			const hinted = { ...asksHint, step: dueAnswerOrHelp(await visitStep(store, visit), asksHint), reply: 'Think about the salt.' };
			const step = await roomNextStep(store, visit, pageSnapshot(hinted), { text });
			assert.deepEqual(step, dueStep(0), text);
			assert.deepEqual(await judge(store, skips(), visit, pageSnapshot(hinted, answerTurn(step, text)), '2'), { grade: 'recorded' }, text);
			assert.deepEqual((await store.checks(visit, [owner])).map(facts), [toldFacts], text);
		}
	});

	it('a try that also says I don\'t know keeps its grade, and is not known without help when the grader skips it', async () => {
		const text = 'Salt pulls water in, I don\'t know why';
		for (const [model, expected] of [[fakeModel({ grade: { result: 'partial' } }), ['page-1', 0, 'partial', undefined, true, false, false, 'partly']], [skips(), unhelpedFacts]]) {
			const store = await answered();
			const visit = `${owner}:later`;
			const step = await visitStep(store, visit);
			assert.deepEqual(await judge(store, model, visit, pageSnapshot(answerTurn(step, text)), '1'), { grade: 'recorded' });
			assert.equal(model.prompts.length, 1, 'the grader read it first');
			assert.deepEqual((await store.checks(visit, [owner])).map(facts), [expected]);
		}
	});

	it('a skipped message that is no give-up stores nothing, and a give-up counts once sent, also when its reply was lost', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit);
		for (const text of ['tell me more', 'don\'t tell me yet', 'give me a second', 'Salt pulls it, tell me if I\'m right']) {
			assert.deepEqual(await judge(store, skips(), visit, pageSnapshot(answerTurn(step, text)), '1'), { grade: 'skipped' }, text);
		}
		assert.deepEqual(await store.checks(visit, [owner]), []);
		for (const [outcome, grade] of [['failed', 'recorded'], ['aborted', 'already']]) {
			assert.deepEqual(await judge(store, skips(), visit, pageSnapshot({ ...answerTurn(step, 'just tell me'), outcome }), '1'), { grade }, outcome);
		}
	});

	it('a give-up and a wrong answer get the same next check, a day on, even after a month\'s gap', async () => {
		for (const [text, model] of [['just tell me', fakeModel()], ['Water leaves the cell.', fakeModel({ grade: { result: 'wrong' } })]]) {
			const store = await answered();
			for (const [later, hours] of [[0, 24], [1, 192]]) {
				await store.recordCheck(home, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, seenHelp: false, result: 'correct', response: 'free',
					submissionId: `own-${later}`, callId: `grade-own-${later}`, turn: 4 + later, at: at(hours).toISOString(), later });
			}
			const nextCheck = async () => Date.parse(mapView(pageMap(), await store.mapChecks(home, [owner])).rooms[0].nextCheckAt);
			const dueAt = await nextCheck();
			assert.ok(dueAt > at(192 + 24 * 8).getTime(), 'the gap had grown past a week');
			const now = new Date(dueAt + 3_600_000);
			const visit = `${owner}:later`;
			const step = await visitStep(store, visit, now);
			assert.deepEqual(await judge(store, model, visit, pageSnapshot(answerTurn(step, text)), '1', now), { grade: 'recorded' }, text);
			assert.equal(await nextCheck(), now.getTime() + 24 * 3_600_000, text);
		}
	});

	it('two tabs that give up one later check together store one result, and a second pass stores no more', async () => {
		const store = await answered();
		const visits = [`${owner}:tab-1`, `${owner}:tab-2`];
		const states = [];
		for (const visit of visits) states.push(pageSnapshot(answerTurn(await visitStep(store, visit), 'just tell me')));
		const grades = await Promise.all(visits.map((visit, index) => judge(store, fakeModel(), visit, states[index], '1')));
		assert.deepEqual(grades.map(({ grade }) => grade).sort(), ['recorded', 'skipped']);
		const stored = grades.findIndex(({ grade }) => grade === 'recorded');
		assert.deepEqual(await judgeSubmission({ store, complete: fakeModel().complete, conversationId: visits[stored], snapshot: states[stored], submissionId: '1', now: at(26), catchUp: true }), { grade: 'already' });
		assert.deepEqual((await store.mapChecks(home, [owner])).map((check) => check.later), [undefined, 0]);
	});

	it('a grade that calls the later answer a placement stores nothing, and the check stays due', async () => {
		for (const text of [answer, 'I don\'t know']) {
			const store = await answered();
			const visit = `${owner}:later`;
			const step = await visitStep(store, visit);
			const model = fakeModel({ grade: { kind: 'placement' } });
			const { grade } = await judge(store, model, visit, pageSnapshot(answerTurn(step, text)), '1');
			assert.deepEqual([grade, model.prompts.length], ['failed', 2], text);
			assert.deepEqual(await store.checks(visit, [owner]), []);
			assert.deepEqual(await visitStep(store, `${owner}:later-2`), dueStep(0));
		}
	});

	it('one result for each later check', async () => {
		const store = await answered();
		const visits = [`${owner}:tab-1`, `${owner}:tab-2`];
		const steps = [await visitStep(store, visits[0]), await visitStep(store, visits[1])];
		assert.deepEqual(await judge(store, fakeModel(), visits[0], pageSnapshot(answerTurn(steps[0])), '1'), { grade: 'recorded' });
		assert.deepEqual(await judge(store, fakeModel(), visits[1], pageSnapshot(answerTurn(steps[1])), '1'), { grade: 'skipped' });
		assert.deepEqual(await store.checks(visits[1], [owner]), []);
	});

	it('two tabs that answer one later check together store one result', async () => {
		const store = await answered();
		const visits = [`${owner}:tab-1`, `${owner}:tab-2`];
		const steps = [await visitStep(store, visits[0]), await visitStep(store, visits[1])];
		const grades = await Promise.all(visits.map((visit, index) => judge(store, fakeModel(), visit, pageSnapshot(answerTurn(steps[index])), '1')));
		assert.deepEqual(grades.map(({ grade }) => grade).sort(), ['recorded', 'skipped']);
		assert.deepEqual((await store.mapChecks(home, [owner])).map((check) => check.later), [undefined, 0]);
		assert.equal((await visitStep(store, `${owner}:next`, at(24 * 60))).later, 1, 'the next sitting is the second later check');
	});

	it('help before the later answer marks it helped', async () => {
		const store = await answered();
		const visit = `${owner}:later`;
		const asksHint = { text: 'can I have a hint?' };
		const hint = dueAnswerOrHelp(await visitStep(store, visit), asksHint);
		assert.deepEqual(hint, { kind: 'room-help', roomTitle: pageGoal, open: { question, keyIdeas: [pageLine] }, due: dueStep(0) });
		const hinted = { ...asksHint, step: hint, reply: 'Think about the salt.' };
		const step = await roomNextStep(store, visit, pageSnapshot(hinted), { text: answer });
		assert.deepEqual(step, dueStep(0));
		const model = fakeModel();
		const state = pageSnapshot(hinted, answerTurn(step));
		assert.deepEqual(await judge(store, model, visit, state, '1'), { grade: 'skipped' });
		assert.deepEqual(await judge(store, model, visit, state, '2'), { grade: 'recorded' });
		assertKeyed(model);
		const [check, ...more] = await store.checks(visit, [owner]);
		assert.deepEqual([check.submissionId, check.later, check.aided, check.seenHelp, markOf(check, false), more.length], ['2', 0, true, true, 'helped', 0]);
	});

	it('a guest\'s room is checked under the signed-in ids', async () => {
		const guest = 'guest-page';
		const mapHome = `${guest}:one`;
		const store = await answered({ mapHome });
		const visit = `${owner}:later`;
		const step = await visitStep(store, visit, nextDay, { mapHome });
		const [row] = await store.listMaps([owner, guest], nextDay.getTime());
		assert.deepEqual([row.id, row.due.map((room) => room.question)], [mapHome, [question]]);
		assert.deepEqual(step, dueStep(0));
		const model = fakeModel();
		assert.deepEqual(await judge(store, model, visit, pageSnapshot(answerTurn(step)), '1'), { grade: 'recorded' });
		assertKeyed(model);
		assert.deepEqual((await store.mapChecks(mapHome, [owner, guest])).map((check) => [check.roomId, check.later]), [['page-1', undefined], ['page-1', 0]]);
	});
});

describe('a room of a drafted map', () => {
	it('just tell me on a drafted room\'s due question stores nothing in either of two chats, and the room stays due', async () => {
		const map = drawMap({ goal: 'Explain osmosis',
			rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
				{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
			doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }] }).value;
		const store = await answered({ map, roomId: 'membranes' });
		const visits = [`${owner}:tab-1`, `${owner}:tab-2`];
		const steps = [];
		for (const visit of visits) steps.push(await visitStep(store, visit, nextDay, { roomId: 'membranes' }));
		for (const [index, visit] of visits.entries()) {
			assert.equal('later' in steps[index], false, 'a drafted room\'s check has no number to store one result under');
			// "idk man" reaches the grader, which skips it; "just tell me" is skipped by code.
			for (const text of ['just tell me', 'idk man']) {
				assert.deepEqual(await judge(store, skips(), visit, pageSnapshot(answerTurn(steps[index], text)), '1'), { grade: 'skipped' }, text);
			}
			assert.deepEqual(await store.checks(visit, [owner]), []);
		}
		const [row] = await store.listMaps([owner], at(26).getTime());
		assert.deepEqual(row.due.map((room) => room.id), ['membranes']);
	});

	it('the help line follows the latest answer by time, when an older chat is opened again', async () => {
		const map = drawMap({ goal: 'Explain osmosis',
			rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
				{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
			doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }] }).value;
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, map, at(0));
		const [first, second] = [`${owner}:first`, `${owner}:second`];
		const record = (chat, turn, hours, roomId, aided) => store.recordCheck(chat, { roomId, kind: 'explain', unprompted: !aided, aided, seenHelp: aided,
			result: 'correct', response: 'free', submissionId: `s${turn}`, callId: `c${turn}`, turn, at: at(hours).toISOString() });
		const helped = async () => mapView(map, await store.mapChecks(home, [owner])).rooms.find((room) => room.id === 'membranes').helped;
		await openVisit(store, first, home, 'membranes', at(0));
		await record(first, 1, 1, 'membranes', true);
		assert.equal(await helped(), true);
		await openVisit(store, second, home, 'membranes', at(26));
		await record(second, 1, 26, 'salt', false);
		await record(second, 2, 27, 'membranes', false);
		assert.equal(await helped(), false, 'a pass on their own');
		await record(first, 2, 28, 'membranes', true);
		assert.equal(await helped(), true, 'help after the pass, in the older chat');
		await record(first, 3, 60, 'salt', false);
		await record(first, 9, 61, 'membranes', false);
		assert.equal(await helped(), false, 'a pass after that help');
	});

	it('a drafted room\'s due step is today\'s', async () => {
		const canDo = 'Say what a membrane lets through';
		const map = drawMap({
			goal: 'Explain osmosis',
			rooms: [{ id: 'membranes', title: 'Membranes', canDo }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
				{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
			doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }],
		}).value;
		const store = await answered({ map, roomId: 'membranes' });
		assert.deepEqual(await visitStep(store, `${owner}:later`, nextDay, { roomId: 'membranes' }),
			{ kind: 'due-check', roomId: 'membranes', title: 'Membranes', canDo, question: checkQuestion(canDo) });
		const [row] = await store.listMaps([owner], nextDay.getTime());
		assert.deepEqual(row.due.map((room) => [room.id, room.question]), [['membranes', undefined]]);
		const [early] = await store.listMaps([owner], at(5).getTime());
		assert.deepEqual([early.next.id, early.next.checkAt, 'question' in early.next], ['membranes', at(24).toISOString(), false]);
		assert.ok(mapView(map, await store.mapChecks(home, [owner])).rooms.find((room) => room.id === 'membranes').nextCheckAt);
	});
});
