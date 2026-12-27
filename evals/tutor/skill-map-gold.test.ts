import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { questionnaireAnswerPrefix } from '../../src/questionnaire.ts';
import { fenced, isNonAnswer } from '../../src/learning/skill-map-grader.ts';
import { baselineFile, callBound, compareGold, draftGold, goldLabels, gradeGold, loadGold, parseGold, paced, reportLabels, retryOnce, type GoldConversation } from './skill-map-gold.ts';

const conversations = await loadGold();
const goldFile = fileURLToPath(new URL('../skill-map/gold/gold-recursion-01.json', import.meta.url));

/** The learner turn a grade prompt carries, found by its text as the prompt fences it. */
function turnOf(prompt: string) {
	const answer = /Learner's answer:\n"""\n([\s\S]*?)\n"""/u.exec(prompt)?.[1];
	const found = conversations.flatMap((conversation) => conversation.turns).find((turn) => turn.role === 'learner' && fenced(turn.text) === answer);
	if (found?.role !== 'learner') throw new Error(`No gold turn has the answer ${JSON.stringify(answer)}.`);
	return found;
}

/** A grade prompt for an answer to a reply the tutor marked as a reveal asks which room the help was
 * about. Gold has no label for it, so the fakes name the answer's own room, the room the reveal was
 * counted on before the grader named one. */
const helpRoom = (prompt: string, roomId: string) => prompt.includes('- helpRoomId:') ? { helpRoomId: roomId } : {};

/** Replies to each grade prompt with that turn's gold labels. */
const echo = async (prompt: string) => {
	const gold = turnOf(prompt).gold;
	if (!gold.answer) return '{"skip": true}';
	const { roomId, kind, unprompted, aided, result, reasoned, misconception } = gold;
	return JSON.stringify({ roomId, kind, unprompted, aided, result, ...(reasoned === undefined ? {} : { reasoned }), ...(misconception ? { misconception } : {}),
		...helpRoom(prompt, roomId) });
};

const learnerGolds = (list: readonly GoldConversation[]) => list.flatMap((conversation) =>
	conversation.turns.flatMap((turn, index) => turn.role === 'learner' ? [{ gold: turn.gold, first: index === 0, text: turn.text }] : []));

test('every gold file is valid and synthetic', () => {
	assert.ok(conversations.length >= 2, 'the starter set has two conversations');
	assert.ok(new Set(conversations.map((conversation) => conversation.topic)).size >= 2, 'more than one topic');
	const texts = conversations.flatMap((conversation) => conversation.turns.flatMap((turn) => turn.role === 'learner' ? [turn.text] : []));
	assert.equal(new Set(texts).size, texts.length, 'learner texts are unique, so a fake can find a turn by its text');
});

test('a gold file with a bad label is refused, naming the turn', async () => {
	const file = JSON.parse(await readFile(goldFile, 'utf8'));
	const broken = (change: (copy: typeof file) => void) => {
		const copy = structuredClone(file);
		change(copy);
		const parsed = parseGold('gold-recursion-01.json', copy);
		return parsed.ok ? [] : parsed.problems;
	};
	assert.deepEqual(broken(() => {}), []);
	assert.match(broken((copy) => { copy.turns[2].gold.roomId = 'loops'; }).join('\n'), /turns\.2: "loops" is not a room on the map/u);
	assert.match(broken((copy) => { copy.turns[4].text = 'It waits on the call stack.'; }).join('\n'), /turns\.4: response is "card" exactly/u);
	assert.match(broken((copy) => { copy.turns[4].gold.unprompted = true; }).join('\n'), /turns\.4: a card answer is never unprompted/u);
	assert.match(broken((copy) => { copy.turns[0].gold = copy.turns[2].gold; }).join('\n'), /turns\.0: the first learner turn/u);
	assert.match(broken((copy) => { copy.turns[6].gold.kind = 'placement'; }).join('\n'), /turns\.6: kind is placement exactly in the diagnostic/u);
	assert.match(broken((copy) => { copy.turns[6].gold.misconception = 'None'; }).join('\n'), /turns\.6: A correct answer has no misconception/u);
	assert.match(broken((copy) => { copy.turns[6].gold.result = 'maybe'; }).join('\n'), /turns\.6\.gold/u);
	assert.match(broken((copy) => { copy.turns.splice(1, 1); }).join('\n'), /turns alternate/u);
	assert.match(broken((copy) => { copy.id = 'gold-other-01'; }).join('\n'), /file name must be gold-other-01\.json/u);
});

test('the grader reads the answer before when that was graded right, so it can tell its words said back from new help', async () => {
	// Failure case: friend check 2026-12-27, 9 of 13 rooms. The third right answer given alone was stored with help, because the
	// reply before it said the second answer back and the grader never saw that answer.
	const room = conversations.filter(({ id }) => id === 'gold-room-tokens-01');
	const promptsAfter = async (result: string) => {
		const prompts: string[] = [];
		await gradeGold(async (prompt) => { prompts.push(prompt); return JSON.stringify({ roomId: 'tokens', kind: 'explain', unprompted: true, aided: false, result }); }, room, 1);
		return prompts;
	};
	const [first, second] = await promptsAfter('correct');
	assert.doesNotMatch(first!, /answer to an earlier question/u, 'nothing comes before the first answer');
	assert.match(second!, /Learner's answer to an earlier question, already graded right\. [^\n]*\n"""\nIt splits it into pieces it knows/u);
	assert.match(second!, /any word can be built from pieces|a limited set of pieces can spell any word/u, 'graded on the written key, as in the app');
	for (const prompt of await promptsAfter('partial')) assert.doesNotMatch(prompt, /answer to an earlier question/u, 'what a reply adds after a half-right answer stays help');
});

test('a picked card choice is never shown to the grader as an idea the learner stated', async () => {
	const prompts: string[] = [];
	const cards = conversations.filter((conversation) => conversation.turns.some((turn) => turn.role === 'learner' && turn.text.startsWith(questionnaireAnswerPrefix)));
	assert.ok(cards.length);
	await gradeGold(async (prompt) => { prompts.push(prompt);
		return JSON.stringify({ roomId: cards.find(({ map }) => prompt.includes(map.rooms[0]!.id))!.map.rooms[0]!.id, kind: 'explain', unprompted: true, aided: false, reasoned: true, result: 'correct' }); }, cards, 1);
	assert.ok(prompts.some((prompt) => prompt.includes(questionnaireAnswerPrefix)), 'the picks are graded');
	for (const prompt of prompts) assert.ok(!new RegExp(`answer to an earlier question[^\\n]*\\n"""\\n${questionnaireAnswerPrefix}`, 'u').test(prompt));
});

test('a judge that echoes the gold labels scores every item right', async () => {
	const report = await gradeGold(echo, conversations);
	assert.equal(report.summary.items, learnerGolds(conversations).length);
	assert.equal(report.summary.right, report.summary.items);
	assert.equal(report.summary.flipped, 0);
	assert.deepEqual(report.summary.skip, { agree: report.summary.items, total: report.summary.items });
	const answers = learnerGolds(conversations).filter(({ gold }) => gold.answer).length;
	const placements = learnerGolds(conversations).filter(({ gold }) => gold.answer && gold.kind === 'placement').length;
	for (const [field, tally] of Object.entries(report.summary.fields)) {
		const total = field === 'roomId' || field === 'result' ? answers : answers - placements;
		assert.deepEqual(tally, { agree: total, total }, field);
	}
	assert.ok(Object.values(report.summary.buckets).every((count) => count === 0));
	// "I don't know" never lowers a level (plan decision 3), so the echo's levels match gold exactly.
	const differ = report.levels.flatMap(({ conversation, rooms }) => rooms.filter((room) => room.gold !== room.judge).map((room) => `${conversation} ${room.roomId}`));
	assert.deepEqual(differ, [], 'levels from the echoed labels match the gold levels');
	assert.ok(report.levels.some(({ rooms }) => rooms.some((room) => room.gold > 0)), 'the gold replay moves levels');
});

test('a diagnostic answer is scored as the placement the app stores, so the grader is not marked wrong on kind', async () => {
	// The grader's prompt has no placement kind, and in the app the map drafter records diagnostic answers.
	// A judge right on room and result but guessing the rest scores right, and levels match the gold replay.
	const report = await gradeGold(async (prompt) => {
		const gold = turnOf(prompt).gold;
		if (!gold.answer || gold.kind !== 'placement') return echo(prompt);
		return JSON.stringify({ roomId: gold.roomId, kind: 'recall', unprompted: !gold.unprompted, aided: false, result: gold.result,
			...(gold.reasoned === undefined ? {} : { reasoned: gold.reasoned }), ...(gold.result === 'correct' ? {} : { misconception: 'A guess' }),
			...helpRoom(prompt, gold.roomId) });
	}, conversations, 1);
	assert.ok(learnerGolds(conversations).some(({ gold }) => gold.answer && gold.kind === 'placement'), 'gold has diagnostic answers');
	assert.equal(report.summary.right, report.summary.items);
	const differ = report.levels.flatMap(({ conversation, rooms }) => rooms.filter((room) => room.gold !== room.judge).map((room) => `${conversation} ${room.roomId}`));
	assert.deepEqual(differ, []);
	const placements = learnerGolds(conversations).filter(({ gold }) => gold.answer && gold.kind === 'placement').length;
	const answers = learnerGolds(conversations).filter(({ gold }) => gold.answer).length;
	assert.equal(report.summary.fields.kind.total, answers - placements, 'kind is scored only where the grader chooses it');
	assert.equal(report.summary.fields.result.total, answers);
});

test('a judge that grades everything correct shows false credit and graded non-answers', async () => {
	const report = await gradeGold(async (prompt) => {
		const gold = turnOf(prompt).gold;
		const roomId = gold.answer ? gold.roomId : 'base-case';
		return JSON.stringify({ roomId, kind: 'recall', unprompted: false, aided: false, result: 'correct',
			...(gold.answer && gold.response === 'card' ? { reasoned: true } : {}), ...helpRoom(prompt, roomId) });
	}, conversations.filter((conversation) => conversation.id === 'gold-recursion-01'));
	const golds = learnerGolds(conversations.filter((conversation) => conversation.id === 'gold-recursion-01'));
	// Code grades a bare "I don't know" wrong whatever the judge says, so it is never false credit.
	assert.equal(report.summary.buckets['false credit'], golds.filter(({ gold }) => gold.answer && gold.result !== 'correct' && !gold.dontKnow).length);
	assert.equal(report.summary.buckets['non-answer graded'], golds.filter(({ gold, first, text }) => !gold.answer && !first && !isNonAnswer(text)).length,
		'every non-answer but the first turn, which the judge never grades, and those code skips before the judge');
	assert.ok(golds.some(({ gold, first, text }) => !gold.answer && !first && isNonAnswer(text)), 'code skips at least one gold non-answer');
	const misses = Object.values(report.summary.buckets).reduce((sum, count) => sum + count, 0);
	assert.equal(misses, report.summary.items - report.summary.right, 'each miss is in exactly one bucket');
	assert.ok(report.summary.buckets['false credit'] > 0);
});

test('an item whose repeats disagree counts as flipped and is scored on the majority', async () => {
	let first = true;
	const report = await gradeGold(async (prompt) => {
		if (prompt.includes('It would get to the answer faster') && first) {
			first = false;
			return JSON.stringify({ roomId: 'recursive-step', kind: 'predict', unprompted: true, aided: false, result: 'correct', ...helpRoom(prompt, 'recursive-step') });
		}
		return echo(prompt);
	}, conversations);
	assert.equal(report.summary.flipped, 1);
	assert.equal(report.summary.right, report.summary.items, 'two of three repeats agree with the gold');
	assert.equal(report.items.find((item) => item.flipped)?.id, 'gold-recursion-01#5');
});

test('a reply that is never valid JSON is an invalid reply, not a skip', async () => {
	const report = await gradeGold(async () => 'not json', conversations, 1);
	const graded = learnerGolds(conversations).filter(({ first, text }) => !first && !isNonAnswer(text)).length;
	assert.equal(report.summary.buckets['invalid reply'], graded);
});

test('a call that fails keeps its reason, and the run keeps every other turn', async () => {
	const failing = 'It would get to the answer faster';
	const report = await gradeGold(async (prompt) => {
		if (prompt.includes(failing)) throw new Error('The skill map call did not complete (error: 503 Service Unavailable).');
		return echo(prompt);
	}, conversations, 1);
	assert.equal(report.summary.items, learnerGolds(conversations).length, 'every turn is still in the report');
	assert.equal(report.summary.buckets['call failed'], 1);
	assert.equal(report.summary.right, report.summary.items - 1, 'the turns that were graded still score');
	const failed = report.items.find((item) => item.bucket === 'call failed');
	assert.equal(failed?.id, 'gold-recursion-01#5');
	assert.match(failed?.majority.error ?? '', /503 Service Unavailable/u);
});

test('a failed call is tried once more, and a second failure keeps its own reason', async () => {
	const lines: string[] = [];
	const waits: number[] = [];
	const options = { wait: async (ms: number) => { waits.push(ms); }, log: (line: string) => { lines.push(line); } };
	let calls = 0;
	const once = retryOnce(async () => {
		calls += 1;
		if (calls === 1) throw new Error('first: 429 Too Many Requests.');
		return 'reply';
	}, options);
	assert.equal(await once('prompt'), 'reply');
	assert.deepEqual([calls, waits.length], [2, 1]);
	assert.match(lines.join('\n'), /429 Too Many Requests\. Trying it once more/u);
	let tries = 0;
	await assert.rejects(retryOnce(async () => { tries += 1; throw new Error(`attempt ${tries}: 503`); }, options)('prompt'), /attempt 2: 503/u);
	assert.equal(tries, 2, 'never a third try');
	assert.equal(await retryOnce(async () => 'fine', options)('prompt'), 'fine');
	assert.equal(waits.length, 2, 'a call that succeeds first time never waits');
});

test('a 429 retry waits as long as the provider asks', async () => {
	const waits: number[] = [];
	let calls = 0;
	const once = retryOnce(async () => {
		calls += 1;
		if (calls === 1) throw new Error('429: this team\'s limit of 5 requests per minute was reached. Retry after 12s.');
		return 'reply';
	}, { wait: async (ms: number) => { waits.push(ms); }, log: () => {} });
	assert.equal(await once('prompt'), 'reply');
	assert.deepEqual(waits, [13_000]);
});

test('paced calls start at least the gap apart, in order', async () => {
	// The clock stands still, so each call waits out the gaps of the calls asked for before it.
	const waits: number[] = [];
	const call = paced(async (prompt) => prompt, { gap: 13_000, now: () => 0, wait: async (ms: number) => { waits.push(ms); } });
	assert.deepEqual(await Promise.all(['a', 'b', 'c'].map((prompt) => call(prompt))), ['a', 'b', 'c']);
	assert.deepEqual(waits, [13_000, 26_000]);
});

test('comparing two results counts fixed and broken items and applies the gates', async () => {
	const correct = await gradeGold(async (prompt) => {
		const gold = turnOf(prompt).gold;
		return gold.answer ? JSON.stringify({ roomId: gold.roomId, kind: gold.kind, unprompted: gold.unprompted, aided: gold.aided, result: 'correct',
			...(gold.reasoned === undefined ? {} : { reasoned: gold.reasoned }), ...helpRoom(prompt, gold.roomId) }) : '{"skip": true}';
	}, conversations, 1);
	const exact = await gradeGold(echo, conversations, 1);
	const better = compareGold(correct, exact);
	assert.equal(better.fixed.length, correct.summary.items - correct.summary.right);
	assert.deepEqual(better.broken, []);
	const passed = (gates: typeof better.gates) => Object.fromEntries(gates.map((gate) => [gate.gate, gate.pass]));
	assert.deepEqual([passed(better.gates)['False credit not higher'], passed(better.gates)['Non-answer graded not higher'],
		passed(better.gates)['Fixed minus broken is 2 or more']], [true, true, true]);
	const worse = compareGold(exact, correct);
	assert.equal(worse.broken.length, better.fixed.length);
	assert.deepEqual([passed(worse.gates)['False credit not higher'], passed(worse.gates)['Fixed minus broken is 2 or more']], [false, false]);
	assert.equal(worse.gates.length, 4, 'the level replay gate is reported too');
	assert.throws(() => compareGold(exact, { ...exact, items: exact.items.slice(1) }), /different items/u);
});

test('the map draft check retries on later learner turns until a map comes back', async () => {
	const map = JSON.stringify({ goal: 'Bake a tall loaf', doors: [{ from: 'a-room', to: 'd-room' }, { from: 'b-room', to: 'd-room' }, { from: 'c-room', to: 'd-room' }],
		rooms: ['a', 'b', 'c', 'd'].map((id) => ({ id: `${id}-room`, title: id, canDo: `Do ${id}`, ...(id === 'd' ? { goal: true } : {}) })) });
	const drafts = await draftGold(async (prompt) => prompt.includes('---') ? map : '{"skip": true}', conversations, 1);
	assert.deepEqual(drafts.map((draft) => [draft.learnerTurns, draft.map?.goal]), conversations.map(() => [2, 'Bake a tall loaf']));
});

test('the runner refuses to call a model without --live and prints the call count first', async () => {
	const script = fileURLToPath(new URL('./skill-map-gold.ts', import.meta.url));
	const { code, stdout } = await new Promise<{ code: number | null; stdout: string }>((done) => {
		execFile(process.execPath, [script], { env: { PATH: process.env.PATH } },
			(error, out) => done({ code: error ? (typeof error.code === 'number' ? error.code : null) : 0, stdout: out }));
	});
	assert.equal(code, 2);
	assert.match(stdout, new RegExp(`at most ${callBound(conversations, 'grade')} model calls plus one route check[\\s\\S]*Add --live to run it`, 'u'));
	assert.equal(callBound(conversations, 'grade'), learnerGolds(conversations).filter(({ first }) => !first).length * 2 * 2 * 3);
});

test('the committed baseline was graded against the gold files as they are now', { skip: !existsSync(baselineFile) && 'no baseline is committed yet' }, async () => {
	const baseline = JSON.parse(await readFile(baselineFile, 'utf8'));
	assert.equal(baseline.mode, 'grade', 'the baseline is a grade result, not a map draft result');
	assert.equal(reportLabels(baseline), goldLabels(conversations),
		'a gold file changed after the baseline was graded: run the gold set on main and commit that result as the new baseline');
});

test('gold labels from the files match the labels a graded report carries', async () => {
	const report = await gradeGold(echo, conversations, 1);
	assert.equal(reportLabels(report), goldLabels(conversations));
});
