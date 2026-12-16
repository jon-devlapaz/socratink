import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { doorOpen, doorResult, doorSet, gradeDoorAnswer, labRoom, teachReply } from '../src/learning/room-lab.ts';
import { labDay } from '../src/learning/room-lab-day.ts';
import { mountRoomLabRoute, roomLabConversation } from '../src/server/room-lab-route.ts';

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

test('a tutor that says nothing and shows nothing gives no reply, and its tool rounds are capped', async () => {
	const loop = scripted(...Array.from({ length: 9 }, () => [tool('read_room_notes', { room: 'consequences' })]));
	assert.equal(await teachReply(loop.converse, room, gaps, [], []), undefined);
	assert.equal(loop.seen.length, 4);
	const two = scripted([tool('ask_question', { question: 'First?' }, 'a'), tool('ask_question', { question: 'Second?' }, 'b')]);
	assert.deepEqual((await teachReply(two.converse, room, gaps, [], [])).cards, [{ kind: 'question', text: 'Second?' }], 'one question a reply');
});

function lab(model) {
	const app = new Hono();
	mountRoomLabRoute(app, { modelFor: async () => model, gradeWithinMs: 200, teachWithinMs: 200 });
	return (body, to = id) => app.request(`/${encodeURIComponent(to)}/room-lab`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ map: 'utilitarianism', room: 'consequences', tries: 0, ...body }) });
}

test('the route opens a room with its questions and never sends a key idea to the page', async () => {
	const post = lab({ complete: async () => '{"ideas":[true,true],"slip":""}', converse: scripted().converse });
	const opened = await (await post({ action: 'open' })).json();
	assert.deepEqual(opened.questions, doorSet(room, 0).map((check) => check.prompt));
	assert.deepEqual((await (await post({ action: 'open', tries: 1 })).json()).questions, doorSet(room, 1).map((check) => check.prompt));
	for (const check of room.curated.checks.get('consequences')) for (const idea of check.keyIdeas) assert.ok(!JSON.stringify(opened).includes(idea));
	assert.equal((await post({ action: 'open' }, 'learner-lab:chat-1')).status, 400);
	assert.equal((await post({ action: 'open', room: 'nope' })).status, 400);
});

test('the route grades a door answer, takes "I don\'t know" with no model call, and reports a failed grade as unchecked', async () => {
	let calls = 0;
	const post = lab({ complete: async () => { calls += 1; return '{"ideas":[true,false],"slip":"half"}'; }, converse: scripted().converse });
	assert.deepEqual(await (await post({ action: 'door', index: 0, answer: 'the second' })).json(), { grade: { ideas: [true, false], slip: 'half' } });
	const none = await (await post({ action: 'door', index: 0, dontKnow: true })).json();
	assert.deepEqual(none.grade.ideas, [false, false]);
	assert.equal(calls, 1);
	assert.equal((await post({ action: 'door', index: 9, answer: 'x' })).status, 400);
	const broken = lab({ complete: async () => { throw new Error('provider down'); }, converse: scripted().converse });
	assert.deepEqual(await (await broken({ action: 'door', index: 0, answer: 'x' })).json(), { unchecked: true });
});

test('the route gives the verdict from the marks, and a tutor reply for the gaps', async () => {
	const set = doorSet(room, 0);
	const tutor = scripted([text('Let us look at what you wrote.'), tool('ask_question', { question: 'What does each speaker look at?' })]);
	const post = lab({ complete: async () => '', converse: tutor.converse });
	const answers = set.map((check, index) => ({ answer: 'mine', grade: { ideas: check.keyIdeas.map(() => index === 0), slip: '' } }));
	const verdict = await (await post({ action: 'verdict', answers })).json();
	assert.equal(verdict.passed, false);
	assert.deepEqual(verdict.gaps.map((gap) => gap.idea), set[1].keyIdeas);
	assert.equal((await post({ action: 'verdict', answers: answers.slice(0, 1) })).status, 400);
	const taught = await (await post({ action: 'teach', gaps: verdict.gaps, turns: [], worked: [] })).json();
	assert.deepEqual(taught.reply.cards, [{ kind: 'question', text: 'What does each speaker look at?' }]);
	assert.equal((await post({ action: 'teach', gaps: [], turns: [], worked: [] })).status, 400);
});

test('an answer the door takes is an answer the verdict and the tutor take: one length limit', async () => {
	const set = doorSet(room, 0);
	const long = 'word '.repeat(1200);
	const tutor = scripted([text('Let us look.'), tool('ask_question', { question: 'What do they look at?' })]);
	const post = lab({ complete: async () => JSON.stringify({ ideas: set[0].keyIdeas.map(() => false), slip: '' }), converse: tutor.converse });
	const graded = await (await post({ action: 'door', index: 0, answer: long })).json();
	assert.ok(graded.grade, 'the door takes the long answer');
	const answers = set.map((check, index) => ({ answer: index === 0 ? long : 'mine', grade: { ideas: check.keyIdeas.map(() => false), slip: '' } }));
	const response = await post({ action: 'verdict', answers });
	assert.equal(response.status, 200);
	const verdict = await response.json();
	assert.equal((await post({ action: 'teach', gaps: verdict.gaps, turns: [], worked: [] })).status, 200);
	assert.equal((await post({ action: 'verdict', answers: answers.map((entry) => ({ ...entry, answer: 'x'.repeat(16_001) })) })).status, 400);
});

test('the day is read when it is used, and ?day= stands in for it', () => {
	assert.equal(labDay('?map=a', new Date(2026, 11, 16, 23, 59)), '2026-12-16');
	assert.equal(labDay('?map=a', new Date(2026, 11, 17, 0, 1)), '2026-12-17');
	assert.equal(labDay('?day=2026-12-18', new Date(2026, 11, 16)), '2026-12-18');
	assert.equal(labDay('?day=soon', new Date(2026, 11, 16)), '2026-12-16');
});
