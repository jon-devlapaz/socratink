import assert from 'node:assert/strict';
import test from 'node:test';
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

function lab(model, { standIn = true, registered = true, store = createSqliteRoomLabStore(':memory:') } = {}) {
	const app = new Hono();
	mountRoomLabRoute(app, { store, standIn, registered: async () => registered, modelFor: async () => model, gradeWithinMs: 200, teachWithinMs: 200 });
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
	assert.deepEqual((await Promise.all(twice)).map((view) => view.door), [1, 1]);
	const last = await Promise.all([post.json({ action: 'door', dontKnow: true }), post.json({ action: 'door', dontKnow: true })]);
	assert.deepEqual(last.map((view) => view.tries.length), [1, 1], 'one try');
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
	mountSkillMapRoute(app, maps, undefined, { learner: async () => learner, store: {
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
