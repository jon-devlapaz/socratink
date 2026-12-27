import { notJson } from '../src/learning/skill-map-grader.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { roomOpening, roomStartStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';

const id = 'learner-judge:one';
const mapReply = JSON.stringify({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
});
const gradeReply = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' });

/** Answers map prompts with `map` and grade prompts with `grade`, and keeps every prompt. */
function fakeModel(map = mapReply, grade = gradeReply) {
	const prompts = [];
	const model = { prompts, map, complete: async (prompt) => { prompts.push(prompt); return prompt.startsWith('You plan a skill map') ? model.map : grade; } };
	return model;
}
const snapshot = (...turns) => ({
	revision: 1,
	submissions: turns.map(([text], index) => ({ id: String(index + 1), text, outcome: 'completed' })),
	messages: turns.flatMap(([text, reply], index) => [{ role: 'user', submissionId: String(index + 1), text },
		...(reply ? [{ role: 'assistant', submissionId: String(index + 1), text: reply }] : [])]),
});
const skillMapText = '```text\nTopic: recursion\nbase case       [####......]  2/5\ncall stack      [##........]  1/5\n```';
const newPlanText = '```text\nTopic: recursion\nbase case       [####......]  2/5\nrecursive step  [#.........]  1/5\n```';
const opener = ['I want to learn recursion.', 'What makes a recursion stop?'];
const diagnostic = ['It just stops after enough runs.', `Thanks. Here is where you stand.\n\n${skillMapText}\n\nStart with the base case?`];
const goOn = ['Yes, the base case.', 'What does factorial(1) return?'];
const practice = ['It returns 1.', 'Right. Now, what calls does factorial(3) make?'];
const placed = JSON.stringify({ ...JSON.parse(mapReply), placements: [{ turn: 2, roomId: 'base-case', result: 'wrong' }] });
const owners = ['learner-judge'];
const judge = (store, model, state, submissionId) =>
	judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: state, submissionId });

test('no map is drawn or answer graded before the tutor shows its first skill map', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	assert.deepEqual(await judge(store, model, snapshot(opener), '1'), { map: 'waiting' }, 'logged, so a trigger that never fires shows');
	assert.equal(model.prompts.length, 0, 'the diagnostic is not interrupted by model calls');
	assert.equal(await store.latestMap(id, owners), undefined);
	await store.close();
});

test('a skill map on the tutor\'s first reply, before any answer, draws nothing', async () => {
	// The tutor's first reply in a real production eval (runs/socratink-learners-get-no-clue-to/evidence/prod-eval-after-build-4.json).
	const firstReply = 'Topic: **Why ice floats on water**\n\n```\nTopic: Why ice floats on water                    overall: ######.... 50%\n'
		+ '-----------------------------------------------------------------\nSubskill 1: Density & buoyancy basics              [####........]  2/5\n'
		+ 'Subskill 2: Density change on melting/freezing     [########....]  4/5\n-----------------------------------------------------------------\n```\n\n'
		+ 'I\'ll start by asking a few questions, one at a time, to see what you already know.\n\n**Question 1:** Why does an object float in water in general?';
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	assert.deepEqual(await judge(store, model, snapshot(['Why does ice float?', firstReply]), '1'), { map: 'waiting' });
	assert.equal(model.prompts.length, 0);
	await store.close();
});

test('the tutor\'s first skill map draws the map, from both sides of the diagnostic, and places only tested rooms', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	assert.deepEqual(await judge(store, model, snapshot(opener, diagnostic), '2'), { map: 'drawn' });
	assert.equal(model.prompts.length, 1, 'the diagnostic answer is placed by the draft, not graded again');
	assert.match(model.prompts[0], /Turn 1\nLearner: I want to learn recursion\.\nTutor: What makes a recursion stop\?/);
	const checks = await store.checks(id, owners);
	assert.deepEqual(checks.map((check) => [check.submissionId, check.roomId, check.kind, check.result, check.callId]),
		[['2', 'base-case', 'placement', 'wrong', 'place-1-2']]);
	await store.close();
});

test('a diagnostic answer right after the tutor explained the idea is placed as aided', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const right = JSON.stringify({ ...JSON.parse(mapReply), placements: [{ turn: 2, roomId: 'base-case', result: 'correct' }] });
	const state = snapshot(opener, ['When the input is small enough.', `Right.\n\n${skillMapText}`]);
	// The tutor's reply to the opener explained the base case and marked it as a reveal.
	state.messages[1] = { ...state.messages[1], data: { reveal: [{ kind: 'partial' }] } };
	assert.deepEqual(await judge(store, fakeModel(right), state, '2'), { map: 'drawn' });
	const [placement] = await store.checks(id, owners);
	assert.deepEqual([placement.kind, placement.result, placement.aided], ['placement', 'correct', true]);
	await store.close();
});

test('while the map is a proposal, a tutor map with new subskills re-draws it; after a graded answer it does not', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	model.map = JSON.stringify({ ...JSON.parse(placed), goal: 'Write recursion without the call stack' });
	const changed = ['Can we skip the call stack?', `Sure, here is the new plan.\n\n${newPlanText}`];
	assert.deepEqual(await judge(store, model, snapshot(opener, diagnostic, changed), '3'), { map: 'redrawn' });
	assert.equal((await store.latestMap(id, owners)).version, 2);
	assert.match(model.prompts.at(-1), /Keep these ids/);
	const state = snapshot(opener, diagnostic, changed, goOn, practice);
	assert.deepEqual(await judge(store, model, state, '4'), { grade: 'recorded' }, 'the learner carried on: graded as practice');
	const again = snapshot(opener, diagnostic, changed, goOn, [practice[0], `Good.\n\n${skillMapText}`]);
	assert.deepEqual(await judge(store, model, again, '5'), { grade: 'recorded' }, 'a level-change map after practice is not a re-draw');
	assert.equal((await store.latestMap(id, owners)).version, 2);
	assert.deepEqual(await judge(store, model, again, '5'), { grade: 'already' }, 'a second run of the same turn stores nothing');
	await store.close();
});

// UX dogfood, Dec 4: the tutor shows its map after every level change, and each one re-drew the map
// while it was a proposal, so rooms were renamed and moved between turns and the answer went ungraded.
test('while the map is a proposal, the same subskills at new levels are graded, not re-drawn', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const drafts = model.prompts.length;
	const levelUp = skillMapText.replace('[####......]  2/5', '[######....]  3/5  <- current focus');
	const state = snapshot(opener, diagnostic, [practice[0], `Right.\n\n${levelUp}\n\nWhat calls does factorial(3) make?`]);
	assert.deepEqual(await judge(store, model, state, '3'), { grade: 'recorded' });
	assert.equal(model.prompts.length, drafts + 1, 'one grade call and no new draft');
	assert.equal((await store.latestMap(id, owners)).version, 1);
	await store.close();
});

test('a goal that is still unclear, a failed turn and a non-learner conversation draw nothing', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	assert.deepEqual(await judge(store, fakeModel('{"skip": true}'), snapshot(opener, diagnostic), '2'), { map: 'skipped' });
	const failed = snapshot(opener, diagnostic);
	failed.submissions[1].outcome = 'failed';
	assert.deepEqual(await judge(store, fakeModel(placed), failed, '2'), {});
	assert.deepEqual(await judgeSubmission({ store, complete: fakeModel(placed).complete, conversationId: 'not-a-learner',
		snapshot: snapshot(opener, diagnostic), submissionId: '2' }), {});
	assert.equal(await store.latestMap(id, owners), undefined);
	await store.close();
});

test('if the tutor never shows its map, the map is drawn after the fourth reply past the opener', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	const plain = (n) => [`Answer ${n}.`, `Question ${n + 1}?`];
	const turns = [opener, plain(1), plain(2), plain(3)];
	assert.deepEqual(await judge(store, model, snapshot(...turns), '4'), { map: 'waiting' }, 'three replies is still the diagnostic');
	assert.equal(model.prompts.length, 0);
	assert.deepEqual(await judge(store, model, snapshot(...turns, plain(4)), '5'), { map: 'drawn' });
	assert.equal(model.prompts.length, 1);
	assert.match(model.prompts[0], /Turn 5\nLearner: Answer 4\./);
	assert.deepEqual(await judge(store, model, snapshot(...turns, plain(4), plain(5)), '6'), { grade: 'recorded' }, 'drawn once, then graded');
	await store.close();
});

test('a conversation started from a room grades against that map from its first answer and draws none', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const practice = 'learner-judge:practice';
	assert.equal(await store.linkMap(practice, id, 'base-case'), true);
	const run = (state, submissionId) => judgeSubmission({ store, complete: model.complete, conversationId: practice, snapshot: state, submissionId });
	const start = ['I want to practice Base case.', `What does factorial(0) return?\n\n${skillMapText}`];
	const prompts = model.prompts.length;
	assert.deepEqual(await run(snapshot(start), '1'), {}, 'the opener answers no question');
	assert.deepEqual(await run(snapshot(start, ['It returns 1.', `Right.\n\n${skillMapText}`]), '2'), { grade: 'recorded' },
		'a tutor map in the new conversation is not a new map: the answer is graded');
	assert.equal(model.prompts.length, prompts + 1, 'one grade call, no draft call');
	assert.equal((await store.checks(practice, owners)).length, 1, 'the check is stored under the new conversation');
	assert.equal((await store.checks(id, owners)).length, 1, 'the map\'s own conversation keeps only its placement');
	assert.equal((await store.mapChecks(id, owners)).length, 2, 'the map reads both');
	assert.deepEqual(await run(snapshot(start, ['It returns 1.', 'Right.']), '2'), { grade: 'already' });
	assert.equal(await store.latestMap(practice, owners), undefined, 'no map of its own');
	await store.close();
});

test('after sign-in, a room practiced from a map drawn as a guest grades against that map and draws none', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	const guestMap = 'guest-judge:lesson';
	await judgeSubmission({ store, complete: model.complete, conversationId: guestMap, snapshot: snapshot(opener, diagnostic), submissionId: '2' });
	assert.ok(await store.latestMap(guestMap, ['guest-judge']), 'the guest drew a map');
	// The learner signed in as learner-judge; the link route checked the guest id is their alias.
	const practice = 'learner-judge:after-sign-in';
	assert.equal(await store.linkMap(practice, guestMap, 'base-case'), true);
	const run = (state, submissionId) => judgeSubmission({ store, complete: model.complete, conversationId: practice, snapshot: state, submissionId });
	const start = ['I want to practice Base case.', 'What does factorial(0) return?'];
	const turns = [start, ...[1, 2, 3, 4].map((n) => [`Answer ${n}.`, `Question ${n + 1}?`])];
	const prompts = model.prompts.length;
	assert.deepEqual(await run(snapshot(...turns), '5'), { grade: 'recorded' }, 'graded on the guest map, not drawn anew');
	assert.equal(model.prompts.length, prompts + 1, 'one grade call, no draft call');
	assert.equal(await store.latestMap(practice, owners), undefined, 'no map of its own');
	assert.equal((await store.mapChecks(guestMap, ['learner-judge', 'guest-judge'])).length, 2, 'the answer counts on the guest map');
	await store.close();
});

test('help the tutor marked in the question counts as help on the answer, and the check names its grader and model', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', helpRoomId: 'base-case' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const hinted = snapshot(opener, diagnostic, goOn, practice);
	// The reply to "Yes, the base case." gave a hint, so the next answer leaned on it.
	hinted.messages.find((message) => message.role === 'assistant' && message.submissionId === '3').data = { reveal: [{ kind: 'hint' }] };
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: hinted, submissionId: '4',
		model: 'xiaomi/mimo-v2.6-flash' }), { grade: 'recorded' });
	const [check] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
	assert.deepEqual([check.aided, check.unprompted, check.helpRoomId], [true, false, 'base-case']);
	assert.equal(check.by.model, 'xiaomi/mimo-v2.6-flash');
	assert.match(check.by.grader, /^grade-/u);
	await store.close();
});

test('a hint stays help on the room of the answer that took it, so the answer two turns later is not unprompted', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', helpRoomId: 'base-case' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const turns = [opener, diagnostic, goOn, practice, ['factorial(3) calls factorial(2), then factorial(1).', 'Good. And factorial(0)?']];
	const hinted = snapshot(...turns);
	hinted.messages.find((message) => message.role === 'assistant' && message.submissionId === '3').data = { reveal: [{ kind: 'hint' }] };
	await judge(store, model, hinted, '4');
	await judge(store, model, hinted, '5');
	const checks = await store.checks(id, owners);
	const flags = (submissionId) => { const check = checks.find((each) => each.submissionId === submissionId); return [check.aided, check.unprompted]; };
	assert.deepEqual(flags('4'), [true, false], 'the answer right after the hint');
	assert.deepEqual(flags('5'), [false, false], 'the grader saw no help, but the hint on base-case was two turns back');
	await store.close();
});

test('a hint on another room is help on that room: the next answer is not aided, and a later answer in the hinted room still leans on it', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const grades = [
		{ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', helpRoomId: 'call-stack' },
		{ roomId: 'call-stack', kind: 'explain', unprompted: true, aided: false, result: 'correct' },
	].map((grade) => JSON.stringify(grade));
	const prompts = [];
	const model = { complete: async (prompt) => { prompts.push(prompt); return prompt.startsWith('You plan a skill map') ? placed : grades.shift(); } };
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const turns = [opener, diagnostic, goOn, practice, ['factorial(3) calls factorial(2), then factorial(1).', 'Good. And factorial(0)?']];
	const hinted = snapshot(...turns);
	// The reply to "Yes, the base case." marked a hint, but on the call stack.
	hinted.messages.find((message) => message.role === 'assistant' && message.submissionId === '3').data = { reveal: [{ kind: 'hint' }] };
	assert.deepEqual(await judge(store, model, hinted, '4'), { grade: 'recorded' });
	assert.match(prompts.at(-1), /helpRoomId/);
	await judge(store, model, hinted, '5');
	assert.doesNotMatch(prompts.at(-1), /helpRoomId/, 'only the answer to the marked reply is asked about');
	const checks = await store.checks(id, owners);
	const flags = (submissionId) => { const check = checks.find((each) => each.submissionId === submissionId); return [check.aided, check.unprompted]; };
	assert.deepEqual(flags('4'), [false, true], 'the base-case answer was given alone');
	assert.deepEqual(flags('5'), [false, false], 'the call-stack hint was two turns back');
	await store.close();
});

test('code skips a press of the card\'s Hint and a bare acknowledgement before any grade call', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const before = model.prompts.length;
	assert.deepEqual(await judge(store, model, snapshot(opener, diagnostic, goOn, ['Ok thanks!', 'Next: what does factorial(1) return?']), '4'), { grade: 'skipped' });
	const pressed = snapshot(opener, diagnostic, goOn, ['Asked for a hint.', 'Think about the smallest input.']);
	pressed.submissions[3].cardHelp = { kind: 'hint', sourceId: 'card-1' };
	assert.deepEqual(await judge(store, model, pressed, '4'), { grade: 'skipped' });
	assert.equal(model.prompts.length, before, 'no model call');
	assert.equal((await store.checks(id, owners)).filter((check) => check.submissionId === '4').length, 0);
	await store.close();
});

// Failure case (engine audit, 2026-12-14): a press of See it or Try once more went to the grader as an answer to
// "I can show a full answer.". Code knows the card is a choice, not a question on the subject, so no model decides.
test('code skips a press on the See it card before any grade call', async () => {
	const { formatQuestionnaireAnswers, questionnaireFromPresentQuestion } = await import('../src/questionnaire.ts');
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed);
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const before = model.prompts.length;
	const card = { ...questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.',
		choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }), kind: 'reveal-consent' };
	for (const value of ['see-it', 'try-once-more']) {
		const press = formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: [value] }]);
		const state = snapshot(opener, diagnostic, ['It never stops.', 'card'], [press, 'A recursion stops at its base case.']);
		// The withheld reply shows as the card alone (reveal-consent.ts).
		Object.assign(state.messages.find((message) => message.role === 'assistant' && message.submissionId === '3'), { text: '', data: { questionnaire: [card] } });
		assert.deepEqual(await judge(store, model, state, '4'), { grade: 'skipped' }, value);
	}
	assert.equal(model.prompts.length, before, 'no model call');
	assert.equal((await store.checks(id, owners)).filter((check) => check.submissionId === '4').length, 0);
	await store.close();
});

test('the card\'s I don\'t know is graded wrong and never lowers a level', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'partial' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const pressed = snapshot(opener, diagnostic, goOn, ["I don't know.", 'That is fine. Here is a smaller step.']);
	pressed.submissions[3].cardHelp = { kind: 'unknown', target: 'factorial(1)' };
	assert.deepEqual(await judge(store, model, pressed, '4'), { grade: 'recorded' });
	const [check] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
	assert.deepEqual([check.result, check.dontKnow], ['wrong', true]);
	await store.close();
});

test('code stamps its own view of help: a long unmarked explanation is help even when the grader says unaided', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const lecture = `${'The base case is the input where the function answers without calling itself again. '.repeat(5)}What does factorial(1) return?`;
	await judge(store, model, snapshot(opener, diagnostic, ['Yes, the base case.', lecture], practice), '4');
	await judge(store, model, snapshot(opener, diagnostic, ['Yes, the base case.', lecture], practice, ['factorial(3) calls factorial(2) and factorial(1).', 'Good. Next?']), '5');
	const checks = await store.checks(id, owners);
	const [taught] = checks.filter((each) => each.submissionId === '4');
	const [asked] = checks.filter((each) => each.submissionId === '5');
	assert.deepEqual([taught.aided, taught.seenHelp], [false, true]);
	assert.deepEqual([asked.aided, asked.seenHelp], [false, false]);
	assert.equal(checks.find((each) => each.kind === 'placement').seenHelp, undefined, 'a diagnostic answer is never counted as help taken');
	await store.close();
});

// Failure case (pilot rehearsal P00, 2026-12-13): an answer was stored as seen-help with own credit, and the trace
// held no reason. A grade that failed twice said only "failed". The judge now tells its caller why, for the trace.
test('the judge says what help code saw before the answer, and why a grade was rejected', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const lecture = `${'The base case is the input where the function answers without calling itself again. '.repeat(5)}What does factorial(1) return?`;
	const why = [];
	const run = (complete, state, submissionId) => judgeSubmission({ store, complete, conversationId: id, snapshot: state, submissionId, why: (facts) => why.push(facts) });
	await run(model.complete, snapshot(opener, diagnostic, ['Yes, the base case.', lecture], practice), '4');
	assert.deepEqual(why, [{ 'socratink.help.marked': false, 'socratink.help.statement_words': 70, 'socratink.help.after_right': false }]);
	why.length = 0;
	const garbled = async () => 'I cannot grade this.';
	assert.deepEqual(await run(garbled, snapshot(opener, diagnostic, ['Yes, the base case.', lecture], practice, ['It calls itself twice.', 'Next?']), '5'),
		{ grade: 'failed', problems: [notJson] }, 'the record says why the grade failed');
	assert.deepEqual(why, [{ 'socratink.help.marked': false, 'socratink.help.statement_words': 1, 'socratink.help.after_right': true },
		{ 'socratink.grade.problems': [notJson] }]);
	await store.close();
});

test('a long confirmation of a right answer does not count as help; a long correction of a miss does', async () => {
	const confirm = `Yes. ${'You named the input where the function answers without calling itself again. '.repeat(5)}\n\nWhat does factorial(2) return?`;
	const after = async (result) => {
		const store = createSqliteSkillMapStore(':memory:');
		const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result }));
		await judge(store, model, snapshot(opener, diagnostic), '2');
		await judge(store, model, snapshot(opener, diagnostic, ['It stops at 1.', confirm]), '3');
		await judge(store, model, snapshot(opener, diagnostic, ['It stops at 1.', confirm], ['It returns 2.', 'Good. Next?']), '4');
		const [check] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
		await store.close();
		assert.equal(check.aided, false, 'feedback length alone cannot override the grade');
		return check.seenHelp;
	};
	assert.equal(await after('correct'), false, 'confirming a right answer is not help, so the due-check ladder keeps its rung');
	assert.equal(await after('wrong'), true, 'after a miss the opening paragraph is a correction, which is help');
});

// Prod swarm (2026-12-19): learners who answered within seconds of a confirmation had the next answer stored "with help".
// The answer before is graded in its own pass; when the next answer's pass read the checks first, the confirmation
// counted as a correction. Whether the reply's words were help waits for that grade.
test('a confirmation stays no help when the next answer is judged before the right answer\'s grade is stored', async () => {
	const confirm = `Yes. ${'You named the input where the function answers without calling itself again. '.repeat(5)}\n\nWhat does factorial(2) return?`;
	const store = createSqliteSkillMapStore(':memory:');
	const correct = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	let release;
	const held = new Promise((done) => { release = done; });
	const model = fakeModel(placed, correct);
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const slow = { complete: async (prompt) => { await held; return model.complete(prompt); } };
	const state = snapshot(opener, diagnostic, ['It stops at 1.', confirm], ['It returns 2.', 'Good. Next?']);
	const first = judge(store, slow, state, '3');
	const second = judge(store, model, state, '4');
	setTimeout(release, 50);
	await Promise.all([first, second]);
	const [check] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
	await store.close();
	assert.equal(check.seenHelp, false, 'the right answer\'s grade decides, however late it is stored');
});

test('a grade that never comes is waited for only so long, and the confirmation then counts as help, as before', async () => {
	const confirm = `Yes. ${'You named the input where the function answers without calling itself again. '.repeat(5)}\n\nWhat does factorial(2) return?`;
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' }));
	await judge(store, model, snapshot(opener, diagnostic), '2');
	const state = snapshot(opener, diagnostic, ['It stops at 1.', confirm], ['It returns 2.', 'Good. Next?']);
	assert.equal((await judgeSubmission({ store, complete: async () => 'I cannot grade this.', conversationId: id, snapshot: state, submissionId: '3' })).grade, 'failed');
	const started = Date.now();
	await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: state, submissionId: '4', gradeWaitMs: 300 });
	assert.ok(Date.now() - started < 2_000, 'the wait is bounded');
	const [check] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
	await store.close();
	assert.equal(check.seenHelp, true, 'with no grade for the answer before, its reply counts as help');
});

// Failure cases (Astra's audit of PR 718, 2026-12-27): the grader reads the answer before to tell the learner's own idea
// from new help. After a worked example the idea in it was the tutor's, and a corrected grade was still read as right.
test('the grader reads the answer before only when it stands as right and was given without help', async () => {
	const nextPrompt = async (grade, correct) => {
		const store = createSqliteSkillMapStore(':memory:');
		const model = fakeModel(placed, JSON.stringify({ roomId: 'call-stack', kind: 'explain', unprompted: true, aided: false, result: 'correct', ...grade }));
		await judge(store, model, snapshot(opener, diagnostic), '2');
		const trace = ['f(1) calls f(0), and at zero it returns.', 'Correct. At zero it returns. What makes this recursion stop?'];
		await judge(store, model, snapshot(opener, diagnostic, goOn, trace), '4');
		const [first] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
		assert.equal(first.result, 'correct');
		if (correct) await store.recordCheck(id, { ...first, callId: 'corrected', result: correct });
		await judge(store, model, snapshot(opener, diagnostic, goOn, trace, ['At zero it returns.', 'Yes. Next?']), '5');
		await store.close();
		return model.prompts.at(-1);
	};
	const shown = /answer to an earlier question[^\n]*\n"""\nf\(1\) calls f\(0\)/u;
	assert.match(await nextPrompt({}), shown, 'right and given alone: its ideas are the learner\'s');
	assert.doesNotMatch(await nextPrompt({ aided: true }), shown, 'right after a worked example: its ideas may be the tutor\'s');
	assert.doesNotMatch(await nextPrompt({}, 'partial'), shown, 'the later grade of the same answer replaces the first');
});

test('a late grade that is wrong keeps the reply counted as help, and a message code knows is no answer is not waited for', async () => {
	const confirm = `Yes. ${'You named the input where the function answers without calling itself again. '.repeat(5)}\n\nWhat does factorial(2) return?`;
	const wrong = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' });
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(placed, wrong);
	await judge(store, model, snapshot(opener, diagnostic), '2');
	let release;
	const held = new Promise((done) => { release = done; });
	const slow = { complete: async (prompt) => { await held; return model.complete(prompt); } };
	const state = snapshot(opener, diagnostic, ['It stops at 1.', confirm], ['It returns 2.', 'Good. Next?']);
	const first = judge(store, slow, state, '3');
	const second = judge(store, model, state, '4');
	setTimeout(release, 50);
	await Promise.all([first, second]);
	const [late] = (await store.checks(id, owners)).filter((each) => each.submissionId === '4');
	assert.equal(late.seenHelp, true, 'only a right answer before turns its feedback into no help');
	await store.close();
	const fresh = createSqliteSkillMapStore(':memory:');
	await judge(fresh, model, snapshot(opener, diagnostic), '2');
	const asked = snapshot(opener, diagnostic, ['Can you explain?', confirm], ['It returns 2.', 'Good. Next?']);
	const started = Date.now();
	assert.equal((await judgeSubmission({ store: fresh, complete: model.complete, conversationId: id, snapshot: asked, submissionId: '4', gradeWaitMs: 5_000 })).grade, 'recorded');
	assert.ok(Date.now() - started < 2_000, 'a request for an explanation is never graded, so its grade is not waited for');
	await fresh.close();
});

// Test accuracy asks for two counts after placement. A free grader can choose Counting cases instead.
async function accuracyRoom(t) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const home = curatedHomeId(owners[0], 'base-rates');
	const { map, checks } = curatedAtHome(home);
	const roomId = 'test-accuracy';
	await store.saveMap(home, map);
	await store.recordCheck(home, await gradePlacement(async () => assert.fail('blank placement'),
		{ map, checks: [], roomId, check: checks.get(roomId)[0], at: '2026-12-11T12:00:00.000Z' }));
	await store.linkMap(id, home, roomId);
	return { store, check: checks.get(roomId)[1], later: checks.get('counting-cases')[0].prompt };
}
const counts = '20 healthy people and 45 sick people.';
const countingGrade = { roomId: 'counting-cases', kind: 'apply', unprompted: true, aided: false, result: 'wrong' };

test('a curated opening retries the entire grade against its private target; a later answer with no written key is graded in the same room', async (t) => {
	const { store, check, later } = await accuracyRoom(t);
	const opening = await roomOpening(store, id);
	assert.equal(opening.question, check.prompt);
	assert.ok(!('roomId' in opening) && !('keyIdeas' in opening));
	const prompts = [];
	const model = { complete: async (prompt) => {
		prompts.push(prompt);
		return JSON.stringify(prompts.length >= 2 ? { ...countingGrade, roomId: 'test-accuracy', result: 'correct' } : countingGrade);
	} };
	const state = snapshot([counts, later], ['116 positives.']);
	assert.deepEqual(await judge(store, model, state, '1'), { grade: 'recorded' });
	assert.deepEqual((await store.checks(id, owners)).map(c => [c.roomId, c.result, c.seenHelp]), [['test-accuracy', 'correct', true]]);
	assert.equal(prompts.length, 2);
	for (const prompt of prompts) {
		assert.match(prompt, /test-accuracy/);
		assert.doesNotMatch(prompt, /counting-cases/);
		for (const idea of check.keyIdeas) assert.ok(prompt.includes(idea));
	}
	assert.match(prompts[1], /rejected: .*test-accuracy/);
	assert.deepEqual(await judge(store, model, state, '2'), { grade: 'recorded' });
	assert.equal(prompts.length, 3);
	assert.ok(prompts[2].includes(later) && !prompts[2].includes(check.keyIdeas[0]));
	// Dogfood swarm, 2026-12-17: graded freely, such an answer could land on any room of the map, and "You are here" jumped there.
	assert.doesNotMatch(prompts[2], /counting-cases/, 'the grader is not offered the other rooms');
	assert.equal((await store.checks(id, owners)).find(c => c.submissionId === '2').roomId, 'test-accuracy');
});

test('two off-target grades for an opening fail without writing either grade', async (t) => {
	const { store } = await accuracyRoom(t);
	const model = fakeModel(mapReply, JSON.stringify(countingGrade));
	const failed = await judge(store, model, snapshot([counts]), '1');
	assert.equal(failed.grade, 'failed');
	assert.match(failed.problems.join(' '), /Grade the answer again against the key ideas/u);
	assert.equal(model.prompts.length, 2);
	assert.deepEqual(await store.checks(id, owners), []);
});

test('a curated opening skips non-answers and asks the grader to skip unrelated answers', async (t) => {
	const { store } = await accuracyRoom(t);
	const model = fakeModel(mapReply, '{"skip":true}');
	assert.deepEqual(await judge(store, model, snapshot(['ok thanks']), '1'), { grade: 'skipped' });
	assert.equal(model.prompts.length, 0);
	assert.deepEqual(await judge(store, model, snapshot(['A base rate is how common a disease is before testing.']), '1'), { grade: 'skipped' });
	assert.equal(model.prompts.length, 1);
	assert.match(model.prompts[0], /unrelated.*"skip": true/i);
	assert.deepEqual(await store.checks(id, owners), []);
});

// A library room with an assigned reading (utilitarianism, rights-objection), placed on nothing, so its first visit shows the reading.
const readingOwner = 'learner-reading';
const readingHome = curatedHomeId(readingOwner, 'utilitarianism');
async function readingMap() {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(readingHome, curatedAtHome(readingHome).map);
	return store;
}

// Predicted by a fresh Astra review (2026-12-20), from reading the code: the judge rebuilds a room's opening when it
// grades (findOpening), and studiedBefore asks whether ANOTHER visit has a check NOW. Two visits that both opened on the
// reading before either was graded both showed it. If the second visit's answer is graded first, the first visit's
// grade no longer finds the reading, so an answer written under the reading is stored as the learner's own work.
test('an answer under a reading stays helped when another visit to the room is graded first', async () => {
	const store = await readingMap();
	try {
		const complete = async () => JSON.stringify({ roomId: 'rights-objection', kind: 'recall', unprompted: true, aided: false, result: 'partial' });
		const visits = [`${readingOwner}:util-1`, `${readingOwner}:util-2`];
		const snapshots = [];
		for (const id of visits) {
			await store.linkMap(id, readingHome, 'rights-objection');
			// Both open before either is graded: each screen shows the reading, and the engine stores that step.
			const step = await roomStartStep(store, id);
			assert.ok(step.reading, `${id} opened on the reading`);
			const text = 'They saved three by killing one, but he had a right to life.';
			snapshots.push({ revision: 1, submissions: [{ id: 'a', text, outcome: 'completed', step }], messages: [{ role: 'user', submissionId: 'a', text }] });
		}
		// Graded in reverse order: the second visit's grade lands first.
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: visits[1], snapshot: snapshots[1], submissionId: 'a' }), { grade: 'recorded' });
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: visits[0], snapshot: snapshots[0], submissionId: 'a' }), { grade: 'recorded' });
		for (const id of visits) {
			const [check] = await store.checks(id, [readingOwner]);
			assert.equal(check.seenHelp, true, `${id}: the reading was on screen above the question, so the answer is help`);
			assert.equal(check.helpFrom, 'reading', `${id}: the help was the reading`);
		}
	} finally { await store.close(); }
});

// The same gap on the catch-up path: a grade that failed is graded again later (engine.ts catchUp), by when another visit
// to the room may have stored its own check.
test('a re-grade after a failed grade keeps the reading as help when another visit was graded meanwhile', async () => {
	const store = await readingMap();
	try {
		const graded = JSON.stringify({ roomId: 'rights-objection', kind: 'recall', unprompted: true, aided: false, result: 'partial' });
		const visits = [`${readingOwner}:util-1`, `${readingOwner}:util-2`];
		const snapshots = [];
		for (const id of visits) {
			await store.linkMap(id, readingHome, 'rights-objection');
			const step = await roomStartStep(store, id);
			assert.ok(step.reading, `${id} opened on the reading`);
			const text = 'They saved three by killing one, but he had a right to life.';
			snapshots.push({ revision: 1, submissions: [{ id: 'a', text, outcome: 'completed', step }], messages: [{ role: 'user', submissionId: 'a', text }] });
		}
		const outage = async () => { throw new Error('grader down'); };
		await assert.rejects(judgeSubmission({ store, complete: outage, conversationId: visits[0], snapshot: snapshots[0], submissionId: 'a' }), /grader down/);
		assert.deepEqual(await store.checks(visits[0], [readingOwner]), [], 'the failed grade stores nothing');
		// The engine catches up on the learner's next message (engine.ts), so that message is in the snapshot.
		snapshots[0].submissions.push({ id: 'b', text: 'Is that right?', outcome: 'completed' });
		snapshots[0].messages.push({ role: 'user', submissionId: 'b', text: 'Is that right?' });
		assert.deepEqual(await judgeSubmission({ store, complete: async () => graded, conversationId: visits[1], snapshot: snapshots[1], submissionId: 'a' }), { grade: 'recorded' });
		assert.deepEqual(await judgeSubmission({ store, complete: async () => graded, conversationId: visits[0], snapshot: snapshots[0], submissionId: 'a', catchUp: true }), { grade: 'recorded' });
		const [check] = await store.checks(visits[0], [readingOwner]);
		assert.equal(check.seenHelp, true, 'the caught-up answer was written under the reading');
		assert.equal(check.helpFrom, 'reading');
	} finally { await store.close(); }
});

// Astra's audit of PR 633: a room-start step stored before PR 443 holds the question and reading the screen showed, but no key.
test('a catch-up grade of an opening stored without its key takes the key from the authored question, keeping the reading', async () => {
	const store = await readingMap();
	try {
		const id = `${readingOwner}:util-legacy`;
		await store.linkMap(id, readingHome, 'rights-objection');
		const { keyIdeas: _key, ...step } = await roomStartStep(store, id);
		assert.ok(step.reading, 'the stored opening showed the reading');
		const text = 'They saved three by killing one, but he had a right to life.';
		const snapshot = { revision: 1, submissions: [{ id: 'a', text, outcome: 'completed', step }, { id: 'b', text: 'ok', outcome: 'completed' }],
			messages: [{ role: 'user', submissionId: 'a', text }, { role: 'user', submissionId: 'b', text: 'ok' }] };
		const graded = JSON.stringify({ roomId: 'rights-objection', kind: 'recall', unprompted: true, aided: false, result: 'partial' });
		assert.deepEqual(await judgeSubmission({ store, complete: async () => graded, conversationId: id, snapshot, submissionId: 'a', catchUp: true }), { grade: 'recorded' });
		const [check] = await store.checks(id, [readingOwner]);
		assert.equal(check.seenHelp, true, 'the reading the screen showed still counts');
		assert.equal(check.helpFrom, 'reading');
	} finally { await store.close(); }
});

test('an opening stored without its key, whose question no longer matches an authored one, is not graded', async () => {
	const store = await readingMap();
	try {
		const id = `${readingOwner}:util-legacy`;
		await store.linkMap(id, readingHome, 'rights-objection');
		const { keyIdeas: _key, ...step } = await roomStartStep(store, id);
		const text = 'They saved three by killing one, but he had a right to life.';
		const snapshot = { revision: 1, submissions: [{ id: 'a', text, outcome: 'completed', step: { ...step, question: 'A question since reworded?' } }],
			messages: [{ role: 'user', submissionId: 'a', text }] };
		let called = false;
		assert.deepEqual(await judgeSubmission({ store, complete: async () => { called = true; return '{}'; }, conversationId: id, snapshot, submissionId: 'a' }), { grade: 'skipped' });
		assert.equal(called, false, 'no grade call without a safe key');
		assert.deepEqual(await store.checks(id, [readingOwner]), []);
	} finally { await store.close(); }
});
