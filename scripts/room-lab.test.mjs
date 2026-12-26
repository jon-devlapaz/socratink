import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { deriveMap, helpInForce } from '../src/learning/skill-map.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { Hono } from 'hono';
import { doorOpen, doorResult, doorSet, gradeDoorAnswer, labRoom, teachReply } from '../src/learning/room-lab.ts';
import { acceptedDay, labDay, serverDay } from '../src/learning/room-lab-day.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { mountRoomLabRoute, roomLabConversation } from '../src/server/room-lab-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';

const room = labRoom('utilitarianism', 'consequences');
const id = roomLabConversation('learner-lab');
const text = (words) => ({ type: 'text', text: words });
const tool = (name, args, callId = name) => ({ type: 'toolCall', id: callId, name, arguments: args });
/** A tutor stand-in: each call returns the next scripted content and records the context it was given. */
function scripted(...replies) {
	const seen = [];
	return { seen, converse: async (context) => { seen.push(structuredClone(context)); return { content: replies.shift() ?? [text('Done.')] }; } };
}

test('a room has two door sets, and tries alternate between them so a retry asks new questions', () => {
	assert.equal(room.sets.length, 2);
	const [first, second] = [doorSet(room, 0), doorSet(room, 1)];
	assert.equal(first.length + second.length, room.curated.checks.get('consequences').length);
	assert.ok(first.every((check) => !second.includes(check)));
	assert.equal(doorSet(room, 2), first);
	assert.equal(labRoom('utilitarianism', 'no-such-room'), undefined);
	assert.equal(labRoom('no-such-map', 'consequences'), undefined);
});

test('the door passes only when every key idea of every question is shown; each idea not shown is a gap', () => {
	const set = doorSet(room, 0);
	const all = set.map((check) => ({ prompt: check.prompt, answer: 'a', grade: { ideas: check.keyIdeas.map(() => true), slip: '' } }));
	assert.deepEqual(doorResult(set, all), { passed: true, gaps: [] });
	const oneMissing = structuredClone(all);
	oneMissing[1].grade = { ideas: set[1].keyIdeas.map((_, index) => index !== 0), slip: 'left out the count' };
	const missed = doorResult(set, oneMissing);
	assert.equal(missed.passed, false);
	assert.deepEqual(missed.gaps, [{ prompt: set[1].prompt, idea: set[1].keyIdeas[0], answer: 'a', slip: 'left out the count' }]);
	// An unanswered question is all gaps, never a pass.
	assert.equal(doorResult(set, all.slice(0, 1)).passed, false);
	assert.equal(doorResult(set, all.slice(0, 1)).gaps.length, set[1].keyIdeas.length);
});

test('after a miss the door is shut for that day and open on the next; a pass does not shut it', () => {
	assert.equal(doorOpen([], '2026-12-16'), true);
	assert.equal(doorOpen([{ day: '2026-12-16', passed: false }], '2026-12-16'), false);
	assert.equal(doorOpen([{ day: '2026-12-16', passed: false }], '2026-12-17'), true);
	assert.equal(doorOpen([{ day: '2026-12-16', passed: true }], '2026-12-16'), true);
});

test('a door grade is one yes or no per key idea; a reply that is not that is asked for once more, then gives no grade', async () => {
	const check = doorSet(room, 0)[0];
	const replies = ['not json', '{"ideas":[true,false],"slip":"says nothing about the act itself"}'];
	const prompts = [];
	const grade = await gradeDoorAnswer(async (prompt) => { prompts.push(prompt); return replies.shift(); }, check, 'the second one');
	assert.deepEqual(grade, { ideas: [true, false], slip: 'says nothing about the act itself' });
	assert.equal(prompts.length, 2);
	assert.ok(prompts[0].includes(check.keyIdeas[0]) && prompts[0].includes('the second one'));
	assert.equal(await gradeDoorAnswer(async () => '{"ideas":[true]}', check, 'x'), undefined, 'a wrong count of ideas is not a grade');
});

const gaps = [{ prompt: 'Which reason is about consequences, and why?', idea: 'the second judges by results', answer: 'the first one', slip: 'picked the wrong speaker' },
	{ prompt: 'Why pull the lever?', idea: 'only the outcome counts, not who acts', answer: '', slip: '' }];

test('the tutor is told the gaps and the learner\'s own door answers, has its four tools, and never sees the other door set', async () => {
	const tutor = scripted([text('You wrote "the first one". That speaker judges the act itself.'), tool('ask_question', { question: 'A doctor lies to calm a patient. What would each speaker say?' })]);
	const reply = await teachReply(tutor.converse, room, gaps, [], []);
	assert.deepEqual(reply, { text: 'You wrote "the first one". That speaker judges the act itself.',
		cards: [{ kind: 'question', text: 'A doctor lies to calm a patient. What would each speaker say?' }], worked: [] });
	assert.equal(tutor.seen.length, 1, 'a question ends the reply: no further model call');
	const { systemPrompt, tools } = tutor.seen[0];
	assert.ok(systemPrompt.includes('"the first one"') && systemPrompt.includes('the second judges by results'));
	assert.deepEqual(tools.map((entry) => entry.name), ['read_room_notes', 'ask_question', 'show_worked_example', 'mark_gap_worked']);
	for (const check of doorSet(room, 1)) assert.ok(!systemPrompt.includes(check.prompt), 'tomorrow\'s door questions stay out of the tutor\'s context');
});

test('code runs the tutor\'s tools: room notes come back as a result, and a worked example is a card', async () => {
	const tutor = scripted([tool('read_room_notes', { room: 'consequences' })],
		[text('Here is one case.'), tool('show_worked_example', { title: 'The trolley', steps: ['Count each outcome.', 'Compare them.'] }), tool('ask_question', { question: 'Now you: the promise case?' })]);
	const reply = await teachReply(tutor.converse, room, gaps, [{ who: 'tutor', text: 'Hello' }, { who: 'learner', text: 'I do not get it' }], []);
	const result = tutor.seen[1].messages.at(-1);
	assert.equal(result.role, 'toolResult');
	assert.ok(result.content[0].text.includes(room.curated.lessons.get('consequences').slice(0, 40)));
	assert.deepEqual(reply.cards.map((card) => card.kind), ['example', 'question']);
	assert.ok(tutor.seen[0].messages[0].content.includes('Learner: I do not get it'));
});

test('a gap is marked worked only on the learner\'s own words: the tutor cannot mark it from its own', async () => {
	const turns = [{ who: 'tutor', text: 'What does the second speaker look at?' }, { who: 'learner', text: 'They look at what happens after, the results of the lie.' }];
	const forged = scripted([tool('mark_gap_worked', { gap: 1, evidence: 'the second speaker judges by the results alone' })], [text('Let us keep going.'), tool('ask_question', { question: 'Why?' })]);
	const refused = await teachReply(forged.converse, room, gaps, turns, []);
	assert.deepEqual(refused.worked, []);
	assert.equal(forged.seen[1].messages.at(-1).isError, true);
	const honest = scripted([tool('mark_gap_worked', { gap: 1, evidence: 'They look at what happens after, the results of the lie' })], [text('Yes. That is the idea.')]);
	const marked = await teachReply(honest.converse, room, gaps, turns, []);
	assert.deepEqual(marked.worked, [0]);
	assert.match(honest.seen[1].systemPrompt, /1\. \[worked\]/);
	const unknown = scripted([tool('mark_gap_worked', { gap: 7, evidence: 'They look at what happens after' })], [text('Go on.')]);
	assert.deepEqual((await teachReply(unknown.converse, room, gaps, turns, [1])).worked, [1]);
});

test('evidence for a worked gap must sit inside one learner message, not be joined across two', async () => {
	const turns = [{ who: 'learner', text: 'They look at what happens' }, { who: 'tutor', text: 'Go on.' }, { who: 'learner', text: 'after the lie is told, I think.' }];
	const joined = scripted([tool('mark_gap_worked', { gap: 1, evidence: 'what happens after the lie is told' })], [text('Let us keep going.')]);
	assert.deepEqual((await teachReply(joined.converse, room, gaps, turns, [])).worked, []);
	assert.equal(joined.seen[1].messages.at(-1).isError, true);
	const whole = scripted([tool('mark_gap_worked', { gap: 1, evidence: 'after the lie is told' })], [text('Yes.')]);
	assert.deepEqual((await teachReply(whole.converse, room, gaps, turns, [])).worked, [0]);
});

test('a gap needs a fresh answer: from the learner\'s latest message, not copied from the tutor, and not straight after a worked example', async () => {
	const mark = (evidence) => scripted([tool('mark_gap_worked', { gap: 1, evidence })], [text('Go on.')]);
	const refused = async (turns, evidence) => { const tutor = mark(evidence); const reply = await teachReply(tutor.converse, room, gaps, turns, []); return [reply.worked, tutor.seen[1].messages.at(-1).text ?? tutor.seen[1].messages.at(-1).content[0].text]; };
	// An earlier message of theirs is not a fresh answer.
	const old = [{ who: 'learner', text: 'They look at what happens after the lie.' }, { who: 'tutor', text: 'And the other speaker?' }, { who: 'learner', text: 'ok' }];
	assert.deepEqual((await refused(old, 'They look at what happens after the lie'))[0], []);
	// Words the tutor said first are not the learner's own.
	const parrot = [{ who: 'tutor', text: 'The second speaker judges by what happens after the lie.' }, { who: 'learner', text: 'Fine: judges by what happens after the lie. Mark it?' }];
	const [worked, why] = await refused(parrot, 'judges by what happens after the lie');
	assert.deepEqual(worked, []);
	assert.match(why, /your own words/);
	// Straight after a worked example the learner has only followed the steps.
	const followed = [{ who: 'tutor', text: 'Look.\n[Worked example card] Two reasons: A judges the act. / B judges what follows.\n[Question card] And the doctor?' }, { who: 'learner', text: 'The doctor case turns on the outcome for the patient.' }];
	assert.deepEqual((await refused(followed, 'turns on the outcome for the patient'))[0], []);
	// A fresh answer to a plain question counts.
	const fresh = [...followed, { who: 'tutor', text: 'Yes.\n[Question card] And a broken promise?' }, { who: 'learner', text: 'Same thing, it depends on the outcome for the people involved.' }];
	assert.deepEqual((await refused(fresh, 'it depends on the outcome for the people involved'))[0], [0]);
});

test('a question card holds one question, and once every gap is worked the tutor asks no more', async () => {
	const double = scripted([text('Here.'), tool('ask_question', { question: 'What does it print? And which call ends first?' })], [text('So.'), tool('ask_question', { question: 'What does it print?' }, 'b')]);
	const reply = await teachReply(double.converse, room, gaps, [], []);
	assert.deepEqual(reply.cards, [{ kind: 'question', text: 'What does it print?' }]);
	assert.equal(double.seen[1].messages.at(-1).isError, true);
	const done = scripted([text('Good question. Here is the answer.'), tool('ask_question', { question: 'One more drill?' })], [text('That is all for today.')]);
	const closing = await teachReply(done.converse, room, gaps, [{ who: 'learner', text: 'one last thing?' }], gaps.map((_, index) => index));
	assert.deepEqual(closing.cards, []);
	assert.match(done.seen[0].systemPrompt, /Every gap is worked/);
	assert.match(done.seen[0].systemPrompt, /never "the learner"/);
});

test('a tutor that says nothing and shows nothing gives no reply, and its tool rounds are capped', async () => {
	const loop = scripted(...Array.from({ length: 9 }, () => [tool('read_room_notes', { room: 'consequences' })]));
	assert.equal(await teachReply(loop.converse, room, gaps, [], []), undefined);
	assert.equal(loop.seen.length, 4);
	const two = scripted([tool('ask_question', { question: 'First?' }, 'a'), tool('ask_question', { question: 'Second?' }, 'b')]);
	assert.deepEqual((await teachReply(two.converse, room, gaps, [], [])).cards, [{ kind: 'question', text: 'Second?' }], 'one question a reply');
});

function lab(model, { maps, aliasesOf, standIn = true, registered = true, store = createSqliteRoomLabStore(':memory:') } = {}) {
	const app = new Hono();
	mountRoomLabRoute(app, { store, maps, aliasesOf, standIn, registered: async () => registered, modelFor: async () => model, gradeWithinMs: 200, teachWithinMs: 200 });
	const post = (body, to = id) => app.request(`/${encodeURIComponent(to)}/room-lab`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ map: 'utilitarianism', room: 'consequences', day: '2026-12-16', ...body }) });
	return Object.assign(post, { store, json: async (body, to) => (await post(body, to)).json() });
}
/** A grader stand-in: an answer that says RIGHT shows every idea. */
const marker = (count = { calls: 0 }) => async (prompt) => {
	count.calls += 1;
	const ideas = JSON.parse(prompt.match(/Key ideas: (\[.*\])/)[1]);
	return JSON.stringify({ ideas: ideas.map(() => /RIGHT/.test(prompt.match(/Answer: (".*")/)[1])), slip: 'half' });
};
const allIdeas = [...room.curated.checks.get('consequences')].flatMap((check) => check.keyIdeas);
const noIdeas = (value) => { for (const idea of allIdeas) assert.ok(!JSON.stringify(value).includes(idea), 'no key idea reaches the page'); };

test('the store writes only from the version that was read, so a second tab cannot overwrite a miss', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	assert.deepEqual(await store.read('u', 'm', 'r'), { record: { tries: [] }, version: 0 });
	assert.equal(await store.write('u', 'm', 'r', { tries: [], door: [] }, 0), true);
	assert.equal(await store.write('u', 'm', 'r', { tries: [] }, 0), false, 'a first write that lost');
	const miss = { tries: [{ day: '2026-12-16', passed: false, gaps: [] }] };
	assert.equal(await store.write('u', 'm', 'r', miss, 1), true);
	assert.equal(await store.write('u', 'm', 'r', { tries: [] }, 1), false, 'an old tab');
	assert.deepEqual(await store.read('u', 'm', 'r'), { record: miss, version: 2 });
	assert.deepEqual((await store.read('other', 'm', 'r')).record, { tries: [] });
	await store.clear('u', 'm', 'r');
	assert.equal((await store.read('u', 'm', 'r')).version, 0);
});

test('the route opens a room, shows the door questions only during a try, and never sends a key idea', async () => {
	const post = lab({ complete: marker(), converse: scripted().converse });
	const opened = await post.json({ action: 'open' });
	assert.equal(opened.title, room.title);
	assert.equal(opened.count, doorSet(room, 0).length);
	assert.equal(opened.questions, undefined);
	const stepped = await post.json({ action: 'step' });
	assert.deepEqual(stepped.questions, doorSet(room, 0).map((check) => check.prompt));
	assert.equal(stepped.door, 0);
	noIdeas(stepped);
	assert.equal((await post({ action: 'open' }, 'learner-lab:chat-1')).status, 400);
	assert.equal((await post({ action: 'open', room: 'nope' })).status, 400);
	assert.equal((await post({ action: 'verdict', answers: [] })).status, 400, 'the page cannot ask for a verdict');
});

test('the server keeps the try: a miss shuts the door for the day, the next day asks the other set, a pass is recorded', async () => {
	const count = { calls: 0 };
	const post = lab({ complete: marker(count), converse: scripted().converse });
	await post.json({ action: 'step' });
	assert.equal((await post.json({ action: 'door', answer: 'RIGHT: the second' })).door, 1);
	assert.equal(count.calls, 1);
	const missed = await post.json({ action: 'door', dontKnow: true });
	assert.equal(count.calls, 1, '"I don\'t know" needs no model call');
	assert.equal(missed.door, undefined);
	assert.equal(missed.questions, undefined, 'the next set stays on the server');
	assert.deepEqual(missed.tries.map((entry) => [entry.day, entry.passed]), [['2026-12-16', false]]);
	assert.deepEqual(missed.tries[0].gaps, doorSet(room, 0)[1].keyIdeas.map(() => ({ prompt: doorSet(room, 0)[1].prompt })));
	noIdeas(missed);
	// The same day: the door stays shut whatever the page sends.
	assert.equal((await post.json({ action: 'step' })).door, undefined);
	assert.equal((await post.json({ action: 'door', answer: 'RIGHT' })).tries.length, 1);
	assert.equal((await post.json({ action: 'step', tries: 0, answers: [], passed: true })).tries.length, 1, 'fields a page adds are not read');
	// The next day: the other set, and a pass.
	const next = await post.json({ action: 'step', day: '2026-12-17' });
	assert.deepEqual(next.questions, doorSet(room, 1).map((check) => check.prompt));
	await post.json({ action: 'door', day: '2026-12-17', answer: 'RIGHT one' });
	const through = await post.json({ action: 'door', day: '2026-12-17', answer: 'RIGHT two' });
	assert.deepEqual(through.tries.map((entry) => entry.passed), [false, true]);
	assert.equal((await post.json({ action: 'step', day: '2026-12-18' })).door, undefined, 'a passed door is not taken again');
	// Another learner starts clean.
	assert.deepEqual((await post.json({ action: 'open' }, roomLabConversation('someone-else'))).tries, []);
});

test('a grade that fails records nothing, and two sends of one answer record one answer and one try', async () => {
	const broken = lab({ complete: async () => { throw new Error('provider down'); }, converse: scripted().converse });
	await broken.json({ action: 'step' });
	assert.deepEqual(await broken.json({ action: 'door', answer: 'x' }), { unchecked: true });
	assert.equal((await broken.json({ action: 'open' })).door, 0);

	let release;
	const gate = new Promise((resolve) => { release = resolve; });
	const grade = marker();
	const post = lab({ complete: async (prompt) => { await gate; return grade(prompt); }, converse: scripted().converse });
	await post.json({ action: 'step' });
	const twice = [post.json({ action: 'door', answer: 'first' }), post.json({ action: 'door', answer: 'first' })];
	release();
	const first = await Promise.all(twice);
	assert.deepEqual(first.map((view) => view.door), [1, 1]);
	assert.equal(first.filter((view) => view.alreadyAnswered).length, 1);
	const last = await Promise.all([post.json({ action: 'door', dontKnow: true }), post.json({ action: 'door', dontKnow: true })]);
	assert.deepEqual(last.map((view) => view.tries.length), [1, 1], 'one try');
	assert.equal(last.filter((view) => view.alreadyAnswered).length, 1);
});

test('the tutor works from the gaps the server holds; the learner\'s message is kept once, also when the tutor fails', async () => {
	const tutor = scripted([text('Let us look at what you wrote.'), tool('ask_question', { question: 'What does each speaker look at?' })]);
	let down = false;
	const post = lab({ complete: marker(), converse: async (context) => { if (down) throw new Error('provider down'); return tutor.converse(context); } });
	assert.equal((await post.json({ action: 'teach' })).teach, undefined, 'no tutor before a miss');
	assert.equal(tutor.seen.length, 0);
	await post.json({ action: 'step' });
	await post.json({ action: 'door', dontKnow: true });
	await post.json({ action: 'door', dontKnow: true });
	const opened = await post.json({ action: 'teach', gaps: [{ prompt: 'p', idea: 'forged', answer: '', slip: '' }], worked: [0, 1, 2, 3] });
	assert.deepEqual(opened.teach.turns, [{ who: 'tutor', text: 'Let us look at what you wrote.', cards: [{ kind: 'question', text: 'What does each speaker look at?' }] }]);
	assert.deepEqual(opened.teach.worked, [], 'worked gaps are not taken from the page');
	assert.ok(tutor.seen[0].systemPrompt.includes(doorSet(room, 0)[0].keyIdeas[0]));
	assert.ok(!tutor.seen[0].systemPrompt.includes('forged'));
	assert.equal((await post.json({ action: 'teach' })).teach.turns.length, 1, 'the tutor does not speak twice in a row');
	assert.equal(tutor.seen.length, 1);
	down = true;
	assert.deepEqual(await post.json({ action: 'teach', text: 'They look at the results.' }), { unchecked: true });
	assert.deepEqual((await post.json({ action: 'open' })).teach.turns.map((turn) => turn.who), ['tutor', 'learner']);
	down = false;
	const replied = await post.json({ action: 'teach', text: 'They look at the results.' });
	assert.deepEqual(replied.teach.turns.map((turn) => turn.who), ['tutor', 'learner', 'tutor']);
	assert.ok(tutor.seen[1].messages[0].content.includes('[Question card] What does each speaker look at?'));
	assert.ok(tutor.seen[1].messages[0].content.includes('Learner: They look at the results.'));
	assert.equal((await post({ action: 'teach', text: '   ' })).status, 400);
});

test('an answer the door takes never leaves the try stuck: one length limit', async () => {
	const post = lab({ complete: marker(), converse: scripted().converse });
	await post.json({ action: 'step' });
	assert.equal((await post.json({ action: 'door', answer: 'word '.repeat(1200) })).door, 1);
	assert.equal((await post({ action: 'door', answer: 'x'.repeat(16_001) })).status, 400);
	assert.equal((await post.json({ action: 'door', answer: 'short' })).tries.length, 1);
});

test('outside a preview the page cannot name a far day or start the room over', async () => {
	const now = new Date('2026-12-16T22:00:00Z');
	assert.equal(acceptedDay('2026-12-17', false, now), '2026-12-17');
	assert.equal(acceptedDay('2026-12-15', false, now), '2026-12-15');
	assert.equal(acceptedDay('2026-12-18', false, now), undefined);
	assert.equal(acceptedDay('2026-12-18', true, now), '2026-12-18');
	assert.equal(acceptedDay('2026-13-45', true, now), undefined);
	assert.equal(acceptedDay(undefined, true, now), undefined);
	const live = lab({ complete: marker(), converse: scripted().converse }, { standIn: false });
	const utc = new Date().toISOString().slice(0, 10);
	assert.equal((await live({ action: 'open', day: '2031-01-01' })).status, 400);
	assert.equal((await live.json({ action: 'open', day: utc })).standIn, false);
	assert.equal((await live({ action: 'reset', day: utc })).status, 400);
	const preview = lab({ complete: marker(), converse: scripted().converse });
	await preview.json({ action: 'step' });
	assert.equal((await preview.json({ action: 'reset' })).door, undefined);
});

test('the day is read when it is used, and ?day= stands in for it', () => {
	assert.equal(labDay('?map=a', new Date(2026, 11, 16, 23, 59)), '2026-12-16');
	assert.equal(labDay('?map=a', new Date(2026, 11, 17, 0, 1)), '2026-12-17');
	assert.equal(labDay('?day=2026-12-18', new Date(2026, 11, 16)), '2026-12-18');
	assert.equal(labDay('?day=soon', new Date(2026, 11, 16)), '2026-12-16');
});

test('outside a preview the lab is for signed-in learners: a guest gets no room and no model call', async () => {
	const count = { calls: 0 };
	const utc = new Date().toISOString().slice(0, 10);
	const guest = lab({ complete: marker(count), converse: scripted().converse }, { standIn: false, registered: false });
	const refused = await guest({ action: 'open', day: utc });
	assert.equal(refused.status, 403);
	assert.equal((await refused.json()).error.type, 'sign_in');
	assert.equal((await guest({ action: 'step', day: utc })).status, 403);
	assert.equal((await guest({ action: 'door', day: utc, answer: 'RIGHT' })).status, 403);
	assert.equal(count.calls, 0);
	assert.equal((await guest.store.read('learner-lab', 'utilitarianism', 'consequences')).version, 0);
	// A preview keeps guests, for walks and tests.
	assert.equal((await lab({ complete: marker(), converse: scripted().converse }, { registered: false })({ action: 'open' })).status, 200);
});

test('the door list reads only the requested learner and map', async (t) => {
	const store = createSqliteRoomLabStore(':memory:');
	t.after(() => store.close());
	const record = { tries: [], door: [] };
	await store.write('u', 'm', 'one', record, 0);
	await store.write('u', 'm', 'two', record, 0);
	await store.write('u', 'other', 'three', record, 0);
	await store.write('other', 'm', 'four', record, 0);
	assert.deepEqual(await store.list('u', 'm'), new Map([['one', record], ['two', record]]));
});

test('the map reads all five door states once for the signed-in learner, not the map alias, without private work', async (t) => {
	const maps = createSqliteSkillMapStore(':memory:');
	const store = createSqliteRoomLabStore(':memory:');
	t.after(async () => { await maps.close(); await store.close(); });
	const home = 'old-guest:curated-utilitarianism';
	const typed = 'learner:typed';
	const map = room.curated.map;
	await maps.saveMap(home, map);
	await maps.saveMap(typed, map);
	await maps.linkMap('learner:chat', home, 'consequences');
	const today = new Date().toISOString().slice(0, 10);
	const miss = { day: today, passed: false, gaps };
	const write = (roomId, record) => store.write('learner', room.mapId, roomId, record, 0);
	await write('principle-of-utility', { tries: [miss], teach: { worked: [], turns: [{ who: 'learner', text: 'private' }] } });
	await write('measuring-pleasure', { tries: [{ ...miss, day: '2020-01-01' }] });
	await write('rights-objection', { tries: [miss, { day: today, passed: true, gaps: [] }] });
	await write('defend-a-verdict', { tries: [{ ...miss, day: '2020-01-01' }], door: [] });
	let learner;
	const calls = [];
	const app = new Hono();
	// The old guest id is the learner's own from before sign-in: a link to its map reads only for that reason (Astra, PR 630).
	mountSkillMapRoute(app, maps, async (id) => id === 'learner' ? ['old-guest'] : [], { learner: async () => learner, store: {
		list: (...args) => { calls.push(args); return store.list(...args); },
	} });
	const get = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map;
	const guest = await get(home);
	assert.ok(guest.rooms.every((entry) => !('door' in entry)));
	assert.deepEqual(calls, []);
	learner = 'learner';
	const view = await get(home);
	assert.deepEqual(calls, [['learner', room.mapId]]);
	assert.deepEqual(view.rooms.map((entry) => entry.door), ['untried', 'missed', 'again', 'through', 'untried', 'untried', 'trying']);
	assert.deepEqual({ ...view, library: undefined, rooms: view.rooms.map(({ door, ...entry }) => entry) }, { ...guest, library: undefined });
	assert.equal(view.library, room.mapId);
	assert.equal((await get('learner:chat')).rooms[1].door, 'missed');
	assert.equal((await get(typed)).rooms[1].door, 'missed');
	// An older edition can include a room for which there are no written questions now.
	await maps.saveMap(home, { ...map, version: map.version + 1, rooms: [...map.rooms, { id: 'old', title: 'Old', canDo: 'Explain' }] });
	assert.equal((await get(home)).rooms.at(-1).door, undefined);
});

test('a live page cannot reopen a missed door by sending tomorrow within the accepted calendar range', async () => {
	const post = lab({ complete: marker() }, { standIn: false });
	const day = new Date().toISOString().slice(0, 10);
	const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
	await post.json({ action: 'step', day });
	for (let n = 0; n < doorSet(room, 0).length; n += 1) await post.json({ action: 'door', dontKnow: true, day });
	const locked = await post.json({ action: 'step', day: tomorrow });
	assert.equal(locked.door, undefined);
	assert.equal(locked.today, day);
	assert.equal(locked.tries.at(-1).passed, false);
});

test('the server day follows the hosted time zone across midnight and falls back to UTC', () => {
	const now = new Date('2026-12-16T22:00:00Z');
	assert.equal(serverDay('Asia/Manila', now), '2026-12-17');
	assert.equal(serverDay('not a zone', now), '2026-12-16');
	assert.equal(serverDay(undefined, now), '2026-12-16');
});

const owner = 'learner-lab';
const home = curatedHomeId(owner, room.mapId);
const dayMs = 86_400_000;
const start = Date.parse('2026-12-16T15:00:00Z');
const right = { action: 'door', answer: 'RIGHT' };
const unknown = { action: 'door', dontKnow: true };
const progress = (checks) => deriveMap(room.curated.map, checks, []).rooms.find((entry) => entry.id === room.roomId);

async function liveDoor(t, { saved = home, standIn = false, registered = true, complete = marker() } = {}) {
	t.mock.timers.enable({ apis: ['Date'], now: start });
	const maps = createSqliteSkillMapStore(':memory:');
	if (saved) await maps.saveMap(saved, room.curated.map);
	const post = lab({ complete, model: 'test-model', converse: scripted().converse }, { maps, standIn, registered, aliasesOf: async () => ['old'] });
	t.after(async () => { await maps.close(); await post.store.close(); });
	const send = (body) => post.json({ day: serverDay(), ...body });
	const checks = (id = home) => maps.mapChecks(id, [owner, 'old']);
	return { maps, post, send, checks };
}

test('a live door pass records each question once at hand-in, not a clear, and Home offers the later check', async (t) => {
	const { maps, send, checks } = await liveDoor(t);
	await send({ action: 'step' });
	const first = { ...right, question: 0, attempt: 0 };
	await send(first);
	assert.deepEqual(await checks(), [], 'an unfinished try is not a spaced check');
	assert.equal((await send(first)).door, 1, 'a delayed replay cannot answer the next question');
	t.mock.timers.setTime(start + dayMs);
	const last = { ...right, question: 1, attempt: 0 };
	await Promise.all([send(last), send(last)]);
	await send(last);
	const opened = await send({ action: 'open' });
	assert.equal(opened.tries[0].passed, true);
	noIdeas(opened);
	const stored = await checks();
	assert.equal(stored.length, 2);
	for (const [index, check] of stored.entries()) {
		assert.equal(check.roomId, room.roomId);
		assert.equal(check.kind, 'recall');
		assert.equal(check.result, 'correct');
		assert.equal(check.response, 'free');
		assert.equal(check.aided, false);
		assert.equal(check.unprompted, true);
		assert.equal(check.at, new Date(start + dayMs).toISOString());
		assert.equal(check.submissionId, `door:consequences:2026-12-17:${index}`);
		assert.equal(check.callId, `grade-${check.submissionId}`);
		assert.deepEqual(check.by, { grader: 'door-2026-12-16', model: 'test-model' });
		assert.equal(check.later, undefined);
	}
	assert.equal(progress(stored).level, 2);
	assert.equal(progress(stored).cleared, false);
	assert.deepEqual(progress(stored).toClear.steps.map((step) => step.done), [true, true, false]);
	const [listing] = await maps.listMaps([owner], start + 2 * dayMs);
	assert.equal(listing.due[0].at, new Date(start + 2 * dayMs).toISOString());
	assert.equal(listing.due[0].question, doorSet(room, 1).at(-1).prompt);
});

test('the map gets the winning grades even if a write fails between questions and the page reloads', async (t) => {
	const { maps, post, send, checks } = await liveDoor(t);
	const write = maps.recordCheck.bind(maps);
	let calls = 0;
	maps.recordCheck = async (...args) => { if (++calls === 2) throw new Error('interrupted'); return write(...args); };
	await send({ action: 'step' });
	await send(right);
	assert.equal((await post(unknown)).status, 500);
	assert.equal((await send({ action: 'open' })).tries[0].passed, false);
	assert.deepEqual((await checks()).map((entry) => entry.result), ['correct', 'wrong']);
});

test('a partial counts separately; an unassisted wrong after linked practice lowers level and resets counted answers', async (t) => {
	const { maps, send, checks } = await liveDoor(t, { complete: async (prompt) => JSON.stringify({ ideas: [/PART/.test(prompt), false] }) });
	const practice = `${owner}:practice`;
	await maps.linkMap(practice, home, room.roomId);
	for (const turn of [0, 1]) await maps.recordCheck(practice, { roomId: room.roomId, turn, at: new Date(start - dayMs).toISOString(),
		submissionId: `prior-${turn}`, callId: `call-${turn}`, kind: 'recall', result: 'correct', response: 'free', unprompted: true, aided: false, early: false });
	assert.equal(progress(await checks()).level, 2);
	await send({ action: 'step' });
	await send({ action: 'door', answer: 'PART' });
	await send({ action: 'door', answer: 'wrong' });
	const stored = await checks();
	assert.deepEqual(stored.map((check) => check.result), ['correct', 'correct', 'partial', 'wrong']);
	assert.equal(progress(stored).level, 1);
	assert.deepEqual(progress(stored).toClear.steps.map((step) => step.done), [false, false, false]);
	assert.equal((await maps.listMaps([owner], start + dayMs))[0].due[0].at, new Date(start + dayMs).toISOString());
});

test('a button or written I don’t know needs no grader and never lowers the level', async (t) => {
	const count = { calls: 0 };
	const { maps, send, checks } = await liveDoor(t, { complete: marker(count) });
	await maps.recordCheck(home, { roomId: room.roomId, kind: 'placement', result: 'correct', turn: 0, submissionId: 'placed', callId: 'p', at: new Date(start).toISOString() });
	await send({ action: 'step' });
	await send(unknown);
	await send({ action: 'door', answer: "I don't know" });
	assert.equal(count.calls, 0);
	const stored = await checks();
	assert.deepEqual(stored.slice(1).map((entry) => [entry.result, entry.dontKnow]), [['wrong', true], ['wrong', true]]);
	assert.equal(progress(stored).level, 3);
});

test('teaching writes no check, blocks own credit in practice, then allows a later door try', async (t) => {
	const { maps, post, send, checks } = await liveDoor(t);
	await send({ action: 'step' });
	await send(unknown);
	await send(unknown);
	const before = await checks();
	await send({ action: 'teach' });
	await send({ action: 'teach', text: 'The results decide it.' });
	assert.deepEqual(await checks(), before);
	const practice = `${owner}:practice`;
	await maps.linkMap(practice, home, room.roomId);
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	const judged = await judgeSubmission({ store: maps, roomLab: post.store, conversationId: practice, complete: async () => JSON.stringify(grade),
		submissionId: 'one', snapshot: { submissions: [{ id: 'one', outcome: 'completed', text: 'What matters is what happens next.' }], messages: [] } });
	assert.equal(judged.grade, 'recorded');
	const same = await checks();
	assert.equal(helpInForce(same)(same.at(-1)), true);
	assert.equal(progress(same).toClear.steps[0].done, false);
	t.mock.timers.setTime(start + dayMs);
	await send({ action: 'step' });
	await send(right);
	await send(right);
	const later = await checks();
	assert.equal(later.length, 5);
	assert.deepEqual(later.slice(-2).map(helpInForce(later)), [false, false]);
	assert.deepEqual(progress(later).toClear.steps.map((step) => step.done), [true, true, false]);
	assert.equal((await dueCheckStep(maps, practice, new Date(start + 2 * dayMs))).question, doorSet(room, 1).at(-1).prompt, 'the held-back check can repeat a door question');
});

test('a calendar change alone does not expire help from the door tutor', async (t) => {
	const { send, checks } = await liveDoor(t);
	await send({ action: 'step' });
	await send(unknown);
	await send(unknown);
	await send({ action: 'teach' });
	t.mock.timers.setTime(start + 10 * 3_600_000);
	await send({ action: 'step' });
	await send(right);
	await send(right);
	const stored = await checks();
	assert.deepEqual(stored.map(helpInForce(stored)), [false, false, true, true]);
	assert.equal(progress(stored).toClear.steps[0].done, false);
});

for (const saved of ['old:curated-utilitarianism', `${owner}:typed`]) {
	test(`a door writes to the selected saved copy ${saved}, not another copy`, async (t) => {
		const { maps, send, checks } = await liveDoor(t, { saved });
		await maps.saveMap(home, room.curated.map);
		await send({ action: 'step', from: saved });
		await send(right);
		const receipt = await send({ ...right, from: home });
		assert.equal(receipt.passedElsewhere, true, 'the return map is not the copy pinned on entry');
		assert.equal(receipt.counts, false);
		assert.deepEqual(await checks(), []);
		assert.equal((await checks(saved)).length, 2);
	});
}

for (const settings of [{ saved: null }, { standIn: true }, { standIn: true, registered: false }, { from: 'stranger:curated-utilitarianism' }, { from: `${owner}:curated-recursion` }]) {
	test(`the door works without map writes: ${JSON.stringify(settings)}`, async (t) => {
		const { maps, send, checks } = await liveDoor(t, settings);
		const { from } = settings;
		if (from) await maps.saveMap(from, room.curated.map);
		assert.equal((await send({ action: 'step', from })).counts, false);
		await send({ ...right, from });
		assert.equal((await send({ ...right, from })).tries[0].passed, true);
		assert.deepEqual(await checks(), []);
		if (from) assert.deepEqual(await maps.checks(from, [from.split(':')[0]]), []);
	});
}

test('resuming a linked chat after the door keeps the new answer after the miss', async (t) => {
	const { maps, send, checks } = await liveDoor(t);
	const practice = `${owner}:practice`;
	await maps.linkMap(practice, home, room.roomId);
	const answer = (turn, when) => maps.recordCheck(practice, { roomId: room.roomId, turn, at: new Date(when).toISOString(),
		submissionId: `practice-${turn}`, callId: `call-${turn}`, kind: 'recall', result: 'correct', response: 'free', unprompted: true, aided: false, early: false });
	await answer(0, start - 1000);
	await send({ action: 'step' });
	await send(right);
	await send({ action: 'door', answer: 'wrong' });
	assert.equal(progress(await checks()).toClear.steps[0].done, false);
	await answer(1, start + 1000);
	const stored = await checks();
	assert.equal(stored.at(-1).submissionId, `${practice}/practice-1`);
	assert.equal(progress(stored).toClear.steps[0].done, true);
});

test('a pass from before map credit, or on a different copy, does not claim this map got checks', async (t) => {
	const { maps, post, send } = await liveDoor(t);
	await post.store.write(owner, room.mapId, room.roomId, { tries: [{ day: '2026-12-15', passed: true, gaps: [] }] }, 0);
	assert.equal((await send({ action: 'open' })).counts, false);
	const typed = `${owner}:typed`;
	await maps.saveMap(typed, room.curated.map);
	const step = { action: 'step', room: 'principle-of-utility', from: typed };
	await send(step);
	await send({ ...step, ...right });
	await send({ ...step, ...right });
	assert.equal((await send({ ...step, action: 'open' })).counts, true);
	assert.equal((await send({ ...step, action: 'open', from: home })).counts, false);
	assert.equal((await send({ ...step, action: 'open', from: home })).passedElsewhere, true);
	assert.equal((await send({ action: 'open' })).passedElsewhere, undefined, 'no saved copy for a legacy pass');
});

test('a helped answer stays helped if the paper is left open until a later sitting', async (t) => {
	const { send, checks } = await liveDoor(t);
	await send({ action: 'step' });
	await send(unknown);
	await send(unknown);
	await send({ action: 'teach' });
	t.mock.timers.setTime(start + 10 * 3_600_000);
	await send({ action: 'step' });
	await send(right);
	t.mock.timers.setTime(start + dayMs);
	await send(unknown);
	const stored = await checks();
	assert.equal(helpInForce(stored)(stored[2]), true);
	assert.equal(progress(stored).toClear.steps[0].done, false);
});

test('a stale tab cannot finish a pending hand-in on another saved copy', async (t) => {
	const { maps, post, send, checks } = await liveDoor(t);
	const typed = `${owner}:typed`;
	await maps.saveMap(typed, room.curated.map);
	const write = post.store.write.bind(post.store);
	let unblock;
	const gate = new Promise((resolve) => { unblock = resolve; });
	let waiting;
	const ready = new Promise((resolve) => { waiting = resolve; });
	post.store.write = async (...args) => {
		if (args[3].home === typed && args[4] === 0) { waiting(); await gate; }
		return write(...args);
	};
	const stale = send({ action: 'step', from: typed });
	await ready;
	await send({ action: 'step' });
	await send(right);
	const recordCheck = maps.recordCheck.bind(maps);
	maps.recordCheck = async () => { throw new Error('interrupted'); };
	assert.equal((await post(right)).status, 500);
	maps.recordCheck = recordCheck;
	unblock();
	await stale;
	await send({ action: 'open' });
	assert.deepEqual(await checks(typed), []);
	assert.equal((await checks()).length, 2);
});

test('the consequences questions ask for both speakers’ reasons and whether the actor matters', () => {
	const [[lie, trolley], [promise]] = room.sets;
	for (const check of [lie, promise]) assert.match(check.prompt, /each speaker/i);
	assert.match(trolley.prompt, /who pulls the lever/i);
});

test('a copied question gets no grade, no write and no try; an answer after a quote still goes to the grader', async (t) => {
	const count = { calls: 0 };
	const { send, post, checks } = await liveDoor(t, { complete: marker(count) });
	const { questions } = await send({ action: 'step' });
	const read = () => post.store.read(owner, room.mapId, room.roomId);
	for (const [index, prompt] of questions.entries()) {
		const before = await read();
		for (const answer of [prompt, prompt.replace(/\p{P}/gu, ''), `  ${prompt.toUpperCase().replace(/\s+/g, '\n  ').replace(/’/g, "'")}!!! `]) {
			const response = await post({ action: 'door', answer });
			assert.equal(response.status, 400);
			assert.match((await response.json()).error.message, /own words/);
			assert.equal(count.calls, index);
			assert.deepEqual(await read(), before);
			assert.deepEqual(await checks(), []);
		}
		await send({ action: 'door', answer: `${prompt} My own answer.` });
	}
	assert.equal(count.calls, 2);
	assert.equal((await checks()).length, 2);
});

test('current rule: all ideas true with a contradictory slip still passes and earns correct checks', async (t) => {
	const complete = async () => JSON.stringify({ ideas: [true, true], slip: 'The identity of the person pulling the lever does not matter.' });
	const { send, checks } = await liveDoor(t, { complete });
	await send({ action: 'step' });
	await send(right);
	const verdict = await send({ action: 'door', answer: 'Five outweigh one. Only the outcome counts. But it matters who pulls the lever.' });
	assert.equal(verdict.tries[0].passed, true);
	assert.deepEqual((await checks()).map(({ result }) => result), ['correct', 'correct']);
});

test('the losing hand-in gets an explicit notice, both during grading and after the other tab advances', async (t) => {
	const { send, checks } = await liveDoor(t);
	await send({ action: 'step' });
	for (const question of [0, 1]) {
		const handIn = () => send({ ...right, attempt: 0, question });
		const replies = await Promise.all([handIn(), handIn()]);
		assert.equal(replies.filter((view) => view.alreadyAnswered).length, 1);
		assert.equal((await handIn()).alreadyAnswered, true);
		assert.equal((await send({ action: 'open' })).alreadyAnswered, undefined);
	}
	assert.equal((await checks()).length, 2);
});

/** A fresh chat that opens on the room's later check, with one answer graded right by a scripted grader. */
async function freshAnswer(maps, store, name, at, step = laterCheck) {
	const chat = `${owner}:${name}`;
	await maps.linkMap(chat, home, room.roomId);
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	return judgeSubmission({ store: maps, roomLab: store, conversationId: chat, complete: async () => JSON.stringify(grade), now: new Date(at),
		submissionId: name, snapshot: { submissions: [{ id: name, outcome: 'completed', text: 'What matters is what happens next.', step }], messages: [] } });
}
const held = doorSet(room, 1).at(-1);
const laterCheck = { kind: 'due-check', roomId: room.roomId, title: room.title, question: held.prompt, keyIdeas: held.keyIdeas, later: 0 };
/** One learner message after the room's written questions ran out, and the tutor's reply to it. */
const afterRoom = (id, text) => ({ submissions: [{ id, outcome: 'completed', text, step: { kind: 'room-over', roomTitle: room.title } }],
	messages: [{ role: 'assistant', submissionId: id, text: 'Results decide it, because the view judges an act only by what follows from it.' }] });

test('tutor talk in a finished room is help for that room’s check a minute later, in another chat', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const done = `${owner}:finished-room`;
	await maps.linkMap(done, home, room.roomId);
	const talk = (id, text, at, catchUp = false) => judgeSubmission({ store: maps, roomLab: post.store, conversationId: done, now: new Date(at), catchUp,
		complete: async () => { throw new Error('talk after the room is never graded'); }, submissionId: id, snapshot: afterRoom(id, text) });
	assert.equal((await talk('ask', 'Why do only the results matter?', start)).grade, 'skipped');
	assert.deepEqual(await checks(), [], 'the talk itself writes no check');
	assert.equal((await freshAnswer(maps, post.store, 'soon', start + 60_000)).grade, 'recorded');
	const soon = await checks();
	assert.equal(helpInForce(soon)(soon.at(-1)), true, 'an answer one minute after the explanation is not the learner’s own');
	assert.equal(soon.at(-1).unprompted, false);
	// Twelve hours on, the same answer is the learner's own again.
	// The first later check is stored, so this is the room's next one (one result for each later check).
	await freshAnswer(maps, post.store, 'later', start + 12 * 3_600_000, { ...laterCheck, later: 1 });
	const later = (await checks()).find((check) => check.submissionId.endsWith('/later'));
	assert.deepEqual([later.aided, later.unprompted], [false, true]);
	// A grade that catches up later must not move the time of the help.
	await talk('ask', 'Why do only the results matter?', start + 13 * 3_600_000, true);
	assert.equal((await post.store.read(owner, room.mapId, room.roomId)).record.taughtAt, new Date(start).toISOString());
});

test('asking for the map in a finished room is not help', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const done = `${owner}:finished-room`;
	await maps.linkMap(done, home, room.roomId);
	for (const [id, text] of [['a', 'Map.'], ['b', 'open my map please']]) {
		await judgeSubmission({ store: maps, roomLab: post.store, conversationId: done, now: new Date(start), complete: async () => '', submissionId: id, snapshot: afterRoom(id, text) });
	}
	await freshAnswer(maps, post.store, 'soon', start + 60_000);
	assert.equal((await checks()).at(-1).aided, false);
});

test('a map request in a finished room is help when the reply explains at length', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const done = `${owner}:finished-room`;
	await maps.linkMap(done, home, room.roomId);
	const asked = afterRoom('a', 'show my map');
	const text = Array(5).fill(asked.messages[0].text).join(' ');
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: done, now: new Date(start), complete: async () => '', submissionId: 'a',
		snapshot: { ...asked, messages: [{ ...asked.messages[0], text }] } });
	await freshAnswer(maps, post.store, 'soon', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]]);
});

// A library room's first step with no written question after it goes on with the tutor's own questions, so it has not ended.
for (const [name, step, outcome, helped] of [
	['is help after the library room ended', { kind: 'room-next' }, 'completed', true],
	['is no help when the reply that would end the room failed', { kind: 'room-next' }, 'failed', false],
	['is no help while another written question is open', { kind: 'room-next', next: { question: held.prompt, keyIdeas: held.keyIdeas } }, 'completed', false],
	['is no help while the room goes on with the tutor', { kind: 'room-start', move: 'ask', question: held.prompt, keyIdeas: held.keyIdeas }, 'completed', false],
]) test(`the reply to a message stored with no step ${name}`, async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const visit = `${owner}:visit`;
	await maps.linkMap(visit, home, room.roomId);
	const before = { ...step, roomTitle: room.title, ...(step.kind === 'room-next' ? { open: { question: held.prompt, keyIdeas: held.keyIdeas } } : {}) };
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: visit, now: new Date(start), complete: async () => JSON.stringify({ skip: true }), submissionId: 'b',
		snapshot: { submissions: [{ id: 'a', outcome, text: 'An answer.', step: before }, { id: 'b', outcome: 'completed', text: 'Only what happens next matters.' }],
			messages: [{ role: 'assistant', submissionId: 'a', text: 'What matters here?' }, { role: 'assistant', submissionId: 'b', text: 'Only what happens next counts.' }] } });
	await freshAnswer(maps, post.store, 'soon', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[helped, !helped]]);
});

test('help in a finished room keeps a door try in progress as it is', async (t) => {
	const { maps, post, send } = await liveDoor(t);
	await send({ action: 'step' });
	await send({ ...right, question: 0, attempt: 0 });
	const done = `${owner}:finished-room`;
	await maps.linkMap(done, home, room.roomId);
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: done, complete: async () => '', submissionId: 'ask', snapshot: afterRoom('ask', 'Why?') });
	const { record } = await post.store.read(owner, room.mapId, room.roomId);
	assert.equal(record.door.length, 1);
	assert.ok(record.taughtAt);
});

test('a hint on a later check, then a fresh chat a minute later: the help follows the learner there', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const hinted = `${owner}:hinted-check`;
	await maps.linkMap(hinted, home, room.roomId);
	const help = { kind: 'room-help', roomTitle: room.title, open: { question: held.prompt, keyIdeas: held.keyIdeas }, due: laterCheck };
	const judged = await judgeSubmission({ store: maps, roomLab: post.store, conversationId: hinted, now: new Date(start), submissionId: 'hint',
		complete: async () => { throw new Error('a request for help is never graded'); },
		snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Hint please', step: help }],
			messages: [{ role: 'assistant', submissionId: 'hint', text: 'Think about what the view looks at.' }] } });
	assert.equal(judged.grade, 'skipped');
	await freshAnswer(maps, post.store, 'soon', start + 60_000);
	const [check] = await checks();
	assert.deepEqual([check.aided, check.seenHelp, check.unprompted], [true, true, false]);
});

test('a later check whose first reply failed is still that check: the retry is graded on its key, as the learner’s own', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:retried-check`;
	await maps.linkMap(chat, home, room.roomId);
	const prompts = [];
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	const snapshot = (partial) => ({ submissions: [{ id: 'lost', outcome: 'failed', text: 'What matters is what happens next.', step: laterCheck },
		{ id: 'again', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
		messages: partial ? [{ role: 'assistant', submissionId: 'lost', text: 'Nearly: the view judges an act by' }] : [] });
	const judge = (shown) => judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'again',
		complete: async (prompt) => { prompts.push(prompt); return JSON.stringify(grade); }, snapshot: snapshot(shown) });
	assert.equal((await judge(false)).grade, 'recorded');
	assert.ok(prompts[0].includes(held.prompt));
	const [check] = await checks();
	assert.deepEqual([check.later, check.aided, check.unprompted], [0, false, true], 'a reply that showed nothing was no help');
});

test('a later check retried after a stopped reply that had shown words counts as helped', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:stopped-check`;
	await maps.linkMap(chat, home, room.roomId);
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'again', complete: async () => JSON.stringify(grade),
		snapshot: { submissions: [{ id: 'lost', outcome: 'aborted', text: 'Is it the result?', step: laterCheck }, { id: 'again', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'lost', text: 'Nearly: the view judges an act by what' }] } });
	const [check] = await checks();
	assert.deepEqual([check.later, check.aided, check.seenHelp, check.unprompted], [0, true, true, false]);
});

// Astra's validation of PR 573 (2026-12-18): each of these earned an independent right answer.
const laterHelp = { kind: 'room-help', roomTitle: room.title, open: { question: held.prompt, keyIdeas: held.keyIdeas }, due: laterCheck };
const rightOnOwn = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };

test('a hint on a later check that was stopped after it showed words is still help, in the same chat and in a fresh one', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:stopped-hint`;
	await maps.linkMap(chat, home, room.roomId);
	const shown = [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts' }];
	const stopped = { id: 'hint', outcome: 'aborted', text: 'Hint please', step: laterHelp };
	const never = async () => { throw new Error('a request for help is never graded'); };
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'hint', complete: never,
		snapshot: { submissions: [stopped], messages: shown } });
	await freshAnswer(maps, post.store, 'other-chat', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]], 'a fresh chat a minute later');
});

test('a stopped hint with words counts as help on the answer that follows it in the same chat, with no room record to lean on', async (t) => {
	const { maps, checks } = await liveDoor(t);
	const chat = `${owner}:stopped-hint-same`;
	await maps.linkMap(chat, home, room.roomId);
	await judgeSubmission({ store: maps, conversationId: chat, now: new Date(start), submissionId: 'answer', complete: async () => JSON.stringify(rightOnOwn),
		snapshot: { submissions: [{ id: 'hint', outcome: 'aborted', text: 'Hint please', step: laterHelp }, { id: 'answer', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts' }] } });
	const [check] = await checks();
	assert.deepEqual([check.later, check.seenHelp, check.aided, check.unprompted], [0, true, true, false]);
});

test('“just tell me” on a later check stores no grade, and the explanation it got is help for a fresh chat', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:told`;
	await maps.linkMap(chat, home, room.roomId);
	let calls = 0;
	const judged = await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'tell',
		complete: async () => { calls += 1; return JSON.stringify({ skip: true }); },
		snapshot: { submissions: [{ id: 'tell', outcome: 'completed', text: 'just tell me', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'tell', text: 'Only what happens next counts: the view judges an act by its results.' }] } });
	assert.notEqual(judged.grade, 'recorded');
	assert.deepEqual(await checks(), []);
	await freshAnswer(maps, post.store, 'copied', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]]);
});

test('“idk man” on a later check is stored with help only when a chat before it gave a hint', async (t) => {
	for (const hinted of [false, true]) {
		const { maps, post, checks } = await liveDoor(t);
		if (hinted) {
			const before = `${owner}:hint-before`;
			await maps.linkMap(before, home, room.roomId);
			await judgeSubmission({ store: maps, roomLab: post.store, conversationId: before, now: new Date(start - 60_000), submissionId: 'hint', complete: async () => '',
				snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Hint please', step: laterHelp }], messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts.' }] } });
		}
		const chat = `${owner}:gave-up`;
		await maps.linkMap(chat, home, room.roomId);
		const judged = await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'idk', complete: async () => '{"skip": true}',
			snapshot: { submissions: [{ id: 'idk', outcome: 'completed', text: 'idk man', step: laterCheck }],
				messages: [{ role: 'assistant', submissionId: 'idk', text: 'Only what happens next counts: the view judges an act by its results.' }] } });
		assert.equal(judged.grade, 'recorded');
		assert.deepEqual((await checks()).map((check) => [check.later, check.result, check.dontKnow, check.aided, check.seenHelp, check.unprompted]), [[0, 'wrong', true, hinted, hinted, false]]);
	}
});

test('one later check answered in two chats stores one result', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	assert.equal((await freshAnswer(maps, post.store, 'first-chat', start)).grade, 'recorded');
	assert.equal((await freshAnswer(maps, post.store, 'second-chat', start + 1_000)).grade, 'skipped');
	assert.deepEqual((await checks()).map((check) => check.later), [0]);
});

// Astra's second validation (2026-12-18): the reply is on screen before its grade is stored, or when no grade ever is.
const answered = (id, text = 'It is about who acts.') => ({ submissions: [{ id, outcome: 'completed', text, step: laterCheck }],
	messages: [{ role: 'assistant', submissionId: id, text: 'Not quite: only what happens next counts, never who acts.' }] });

test('feedback on a later check is help for a fresh chat even while that answer’s own grade is still on its way', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:slow-grade`;
	await maps.linkMap(chat, home, room.roomId);
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'first', snapshot: answered('first'),
		complete: async () => {
			// The learner copies the visible correction into a second chat before this grade returns.
			await freshAnswer(maps, post.store, 'copied-fast', start + 5_000);
			return JSON.stringify({ ...rightOnOwn, result: 'wrong' });
		} });
	const copied = (await checks()).find((check) => check.submissionId.endsWith('copied-fast'));
	assert.deepEqual([copied.aided, copied.seenHelp, copied.unprompted], [true, true, false]);
});

test('feedback on a later check is help for a fresh chat when the grade call fails outright', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:grade-down`;
	await maps.linkMap(chat, home, room.roomId);
	await assert.rejects(judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start), submissionId: 'first', snapshot: answered('first'),
		complete: async () => { throw new Error('provider 500'); } }));
	await freshAnswer(maps, post.store, 'after-outage', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]]);
});

test('a right answer on a later check stays the learner’s own when its grade arrives late, after its reply and a follow-up', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:late-grade`;
	await maps.linkMap(chat, home, room.roomId);
	const first = { id: 'first', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck };
	const why = { id: 'why', outcome: 'completed', text: 'Why is that?', step: { kind: 'room-over', roomTitle: room.title } };
	const messages = [{ role: 'assistant', submissionId: 'first', text: 'Right.' }, { role: 'assistant', submissionId: 'why', text: 'Because the view counts only results.' }];
	const judge = (submissionId, at, complete, catchUp = false) => judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(at), submissionId, catchUp, complete,
		snapshot: { submissions: submissionId === 'first' && !catchUp ? [first] : [first, why], messages: submissionId === 'first' && !catchUp ? messages.slice(0, 1) : messages } });
	const down = async () => { throw new Error('provider 500'); };
	// The first grade fails twice, as the engine tries it; the reply was on screen all along.
	await assert.rejects(judge('first', start, down));
	await assert.rejects(judge('first', start + 50, down));
	await judge('why', start + 30_000, down);
	assert.equal((await judge('first', start + 31_000, async () => JSON.stringify(rightOnOwn), true)).grade, 'recorded');
	const [check] = await checks();
	assert.deepEqual([check.later, check.seenHelp ?? false, check.aided, check.unprompted], [0, false, false, true]);
});

test('a later check answered right after a hint in another chat stays helped when its grade arrives late', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const hinted = `${owner}:hint-first`;
	await maps.linkMap(hinted, home, room.roomId);
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: hinted, now: new Date(start), submissionId: 'hint', complete: async () => '',
		snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Hint please', step: laterHelp }], messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts.' }] } });
	const chat = `${owner}:then-answer`;
	await maps.linkMap(chat, home, room.roomId);
	const snapshot = answered('first', 'What matters is what happens next.');
	await assert.rejects(judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start + 60_000), submissionId: 'first', snapshot, complete: async () => { throw new Error('provider 500'); } }));
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start + 13 * 3_600_000), submissionId: 'first', snapshot, catchUp: true, complete: async () => JSON.stringify(rightOnOwn) });
	const [check] = await checks();
	assert.deepEqual([check.aided, check.unprompted], [true, false], 'the help came before the answer, however late the grade');
});

test('a second try of the same grade after a provider failure does not take its own reply for earlier help', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:retried-grade`;
	await maps.linkMap(chat, home, room.roomId);
	let calls = 0;
	const attempt = () => judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(start + calls), submissionId: 'first',
		snapshot: answered('first', 'What matters is what happens next.'),
		complete: async () => { if ((calls += 1) === 1) throw new Error('provider 500'); return JSON.stringify(rightOnOwn); } });
	await attempt().catch(attempt);
	const [check] = await checks();
	assert.deepEqual([check.later, check.aided, check.unprompted], [0, false, true]);
});

test('a help note that could not be written is written by the next try, so a fresh chat still counts as helped', async (t) => {
	const { maps, post, checks } = await liveDoor(t);
	const chat = `${owner}:write-fault`;
	await maps.linkMap(chat, home, room.roomId);
	let faults = 1;
	const lab = { read: post.store.read, write: (...args) => { if (faults-- > 0) throw new Error('storage fault'); return post.store.write(...args); } };
	const attempt = () => judgeSubmission({ store: maps, roomLab: lab, conversationId: chat, now: new Date(start), submissionId: 'tell', complete: async () => JSON.stringify({ skip: true }),
		snapshot: { submissions: [{ id: 'tell', outcome: 'completed', text: 'just tell me', step: laterCheck }], messages: [{ role: 'assistant', submissionId: 'tell', text: 'Only what happens next counts.' }] } });
	await attempt().catch(attempt);
	await freshAnswer(maps, post.store, 'after-fault', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]]);
});

test('a door hand-in keeps the help notes, so a late grade after the door still knows its own reply', async (t) => {
	const { maps, post, send, checks } = await liveDoor(t);
	const chat = `${owner}:before-door`;
	await maps.linkMap(chat, home, room.roomId);
	const snapshot = { submissions: [{ id: 'first', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
		messages: [{ role: 'assistant', submissionId: 'first', text: 'Right.' }] };
	const now = new Date();
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now, submissionId: 'first', snapshot, complete: async () => JSON.stringify({ skip: true }) });
	await send({ action: 'step' });
	await send({ ...right, question: 0, attempt: 0 });
	await send({ ...right, question: 1, attempt: 0 });
	const { record } = await post.store.read(owner, room.mapId, room.roomId);
	assert.equal(record.tries.length, 1, 'the paper was handed in');
	assert.equal(record.talk?.length, 1);
	await judgeSubmission({ store: maps, roomLab: post.store, conversationId: chat, now: new Date(now.getTime() + 60_000), submissionId: 'first', snapshot, catchUp: true, complete: async () => JSON.stringify(rightOnOwn) });
	const late = (await checks()).find((check) => check.later === 0);
	assert.deepEqual([late.aided, late.unprompted], [false, true]);
});

// Real-tutor walk, run 50239509575 (2026-12-18): the tutor marks its hint, as its rules say. 5 of 5 answers after such
// a hint stored no grade, on both sides of the run. The fake tutors of the tests above never mark a hint. A marked
// reply made the grade wait on the grader naming the room of the help. Code showed the question, so code knows the room.
test('an answer to a later check after a hint that the tutor marked is graded as practice, and the grader is not asked which room the hint was about', async (t) => {
	const { maps, checks } = await liveDoor(t);
	const chat = `${owner}:marked-hint`;
	await maps.linkMap(chat, home, room.roomId);
	const prompts = [];
	const judged = await judgeSubmission({ store: maps, conversationId: chat, now: new Date(start), submissionId: 'answer',
		complete: async (prompt) => { prompts.push(prompt); return JSON.stringify(rightOnOwn); },
		snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Can I get a hint?', step: laterHelp }, { id: 'answer', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts.', data: { reveal: [{ kind: 'hint', requested: true }] } }] } });
	assert.deepEqual(judged, { grade: 'recorded' });
	assert.equal(prompts.length, 1, 'one grade call');
	assert.doesNotMatch(prompts[0], /helpRoomId/);
	const [check] = await checks();
	assert.deepEqual([check.later, check.seenHelp, check.aided, check.unprompted, check.helpRoomId], [0, true, true, false, room.roomId]);
});
