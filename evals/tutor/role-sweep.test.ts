import assert from 'node:assert/strict';
import test from 'node:test';
import { placementChatsOf } from './draft-placements.ts';
import { against, creditLine, drafterGroups, helpItems, losesRightGrade, pairItems, practised, score, type HelpAnswers, type Items } from './role-score.ts';
import { gradeGold, loadGold, unseenDirectory } from './skill-map-gold.ts';
import { helpPrompt, helpQuestions, parseRoles, parseScenarios, parseSetups, pooled, scrub, tutorLine } from './role-sweep.ts';
import { budget, callBound, callLedger, dollars, LimitReached, paying, probeBound, turnedAway } from './spend.ts';

test('all means every model at every effort, the live setup always runs, and an unknown setup or role is refused', () => {
	const all = parseSetups('all');
	assert.equal(all.length, 21);
	assert.equal(all[0]?.name, 'claude-sonnet-5-5@low');
	assert.deepEqual(parseSetups('claude-opus-5-6@high').map(({ name }) => name), ['claude-sonnet-5-5@low', 'claude-opus-5-6@high']);
	for (const bad of ['claude-opus-5-6', 'claude-opus-5-6@max', 'other@low', 'claude-opus-5-6@low@low']) assert.throws(() => parseSetups(bad), /Unknown setup/u);
	assert.deepEqual(parseRoles('help,grader'), ['grader', 'help']);
	for (const bad of ['', 'grader,judge']) assert.throws(() => parseRoles(bad), /Name the roles/u);
});

test('a whole setup names the tutor, the grader and the drafter, and the tutor scenarios must exist', () => {
	const [, whole] = parseSetups('claude-opus-5-6@low/claude-sonnet-5-6@high/claude-haiku-5-5@medium');
	assert.deepEqual([whole?.model, whole?.grader, whole?.drafter], ['claude-opus-5-6', { model: 'claude-sonnet-5-6', effort: 'high' }, { model: 'claude-haiku-5-5', effort: 'medium' }]);
	assert.throws(() => parseSetups('claude-opus-5-6@low/claude-sonnet-5-6@high'), /tutor\/grader\/drafter/u);
	assert.equal(parseScenarios('guards').length, 5);
	assert.equal(parseScenarios('pack').length, 27);
	assert.throws(() => parseScenarios('hint-is-marked,hint-is-marked'), /named twice/u);
	for (const bad of ['all', '', 'guards,nope']) assert.throws(() => parseScenarios(bad), /Name the tutor's scenarios/u);
});

test('money is held before a call starts, a call with no known cost keeps its hold, and refused work is remembered', async () => {
	const spend = budget(10);
	const settle = spend.reserve(6);
	assert.throws(() => spend.reserve(5), LimitReached);
	assert.equal(spend.refused(), true);
	settle(1);
	settle(9);
	assert.equal(spend.spent(), 1, 'a hold settles once');
	spend.reserve(9)();
	assert.equal(spend.spent(), 10);
	let calls = 0;
	await assert.rejects(pooled(async () => { calls += 1; spend.reserve(1); return ''; }, 2, async () => {})('one'), LimitReached);
	assert.equal(calls, 1, 'a call the limit refused is not tried again');
	assert.equal(dollars('claude-sonnet-5-5', { input: 1_000_000, output: 100_000 }), 3);
	assert.equal(dollars('claude-sonnet-5-5', { input: 0, output: 0, cacheWrite: 1_000_000 }), 2.5);
	assert.throws(() => dollars('a-model-with-no-price', { input: 1, output: 0 }), /No price/u);
	assert.throws(() => dollars('claude-sonnet-5-5', { input: NaN, output: 0 }), /no usable token count/u);
	assert.ok(callBound('claude-sonnet-5-5', 'x'.repeat(30_000), 16_000) >= dollars('claude-sonnet-5-5', { input: 0, cacheWrite: 10_000, output: 16_000 }));
	assert.ok(probeBound('claude-sonnet-5-5') > dollars('claude-sonnet-5-5', { input: 0, output: 1024 }));
});

test('a call the provider turned away costs nothing, one that broke keeps its hold, and ten of those in a row end the work', async () => {
	const usage = { input: 1000, output: 100 };
	for (const reason of ['The room lab call did not complete (error: 429 {"type":"error"}).', 'The room lab call did not complete (error: jon-local API error (529): {}).', '429 {}']) assert.equal(turnedAway(reason), true, reason);
	for (const reason of ['The room lab call did not complete (aborted: Request was aborted.).', 'The room lab call did not complete (error: Overloaded after 429 words).', '500 {}']) assert.equal(turnedAway(reason), false, reason);
	const spend = budget(100);
	const most = callBound('claude-sonnet-5-5', 'x', 16_000);
	await assert.rejects(paying(spend, 'claude-sonnet-5-5', 16_000, async () => { throw new Error('429 {}'); })('x'));
	assert.equal(spend.spent(), 0);
	await paying(spend, 'claude-sonnet-5-5', 16_000, async () => ({ usage }))('x');
	assert.equal(spend.spent(), dollars('claude-sonnet-5-5', usage));
	const silent = budget(100);
	for (const none of [{ input: 0, output: 0 }, { input: 1000, output: 0 }, { input: 0, output: 100 }]) await assert.rejects(paying(silent, 'claude-sonnet-5-5', 16_000, async () => ({ usage: none }))('x'), /no usable token count/u);
	assert.ok(Math.abs(silent.spent() - 3 * most) < 1e-9, 'a reply that reports no tokens is not free');
	let calls = 0;
	const broken = paying(spend, 'claude-sonnet-5-5', 16_000, async () => { calls += 1; throw new Error('timed out'); });
	for (let call = 0; call < 12; call += 1) await assert.rejects(broken('x'));
	assert.equal(calls, 10);
	assert.ok(Math.abs(spend.spent() - dollars('claude-sonnet-5-5', usage) - 10 * most) < 1e-9);
});

test('a tutor process sends no request that could pass its limit, and a call that never reports its end stays counted', async () => {
	const body = (model: string, size = 0) => ({ method: 'POST', body: JSON.stringify({ model, max_tokens: 16_000, messages: ['x'.repeat(size)] }) });
	const most = callBound('claude-fable-5-2', body('claude-fable-5-2').body, 16_000);
	const ledger = callLedger(most * 2.5);
	let sent = 0;
	const send = ledger.gate(async () => { sent += 1; return new Response(''); });
	await send('https://provider.test', body('claude-fable-5-2'));
	await send('https://provider.test', body('claude-fable-5-2'));
	await assert.rejects(send('https://provider.test', body('claude-fable-5-2')), LimitReached);
	assert.deepEqual([sent, ledger.refused()], [2, true]);
	assert.ok(Math.abs(ledger.spent() - 2 * most) < 1e-9);
	const usage = { input: 1000, output: 100 };
	ledger.ended('claude-fable-5-2', usage, 'answered');
	assert.ok(Math.abs(ledger.spent() - most - dollars('claude-fable-5-2', usage)) < 1e-9);
	ledger.ended('claude-fable-5-2', { input: 0, output: 0 }, 'answered');
	assert.ok(Math.abs(ledger.spent() - most - dollars('claude-fable-5-2', usage)) < 1e-9, 'no reported tokens is not free');
	const mixed = callLedger(100);
	const both = mixed.gate(async () => new Response(''));
	await both('https://provider.test', body('claude-sonnet-5-5', 9000));
	await both('https://provider.test', body('claude-sonnet-5-5'));
	await both('https://provider.test', body('claude-haiku-5-5'));
	mixed.ended('claude-sonnet-5-5', usage, 'refused');
	assert.ok(mixed.spent() > callBound('claude-sonnet-5-5', 'x'.repeat(9000), 16_000), 'the smaller hold goes first, and the other model keeps its own');
	const broke = callLedger(100);
	const pair = broke.gate(async () => new Response(''));
	await pair('https://provider.test', body('claude-sonnet-5-5', 9000));
	await pair('https://provider.test', body('claude-sonnet-5-5'));
	broke.ended('claude-sonnet-5-5', { input: 0, output: 0 }, 'broken');
	broke.ended('claude-sonnet-5-5', usage, 'answered');
	assert.ok(broke.spent() >= callBound('claude-sonnet-5-5', body('claude-sonnet-5-5', 9000).body, 16_000), 'a cost nobody knows keeps the larger hold, since the larger call may be the one that broke');
	await assert.rejects(both(new Request('https://provider.test', body('claude-sonnet-5-5'))), /can't be read/u);
	await assert.rejects(both('https://provider.test', { method: 'POST', body: new Uint8Array(3) }), /can't be read/u);
	await assert.rejects(both('https://provider.test', { method: 'POST', body: '{"model":"claude-sonnet-5-5","messages":[]}' }), /no reply limit/u);
});

test('a failed call is tried four times in all, and no more than the pool size runs at once', async () => {
	let calls = 0;
	await assert.rejects(pooled(async () => { calls += 1; throw new Error('overloaded'); }, 1, async () => {})('x'), /overloaded/u);
	assert.equal(calls, 4);
	let running = 0;
	let most = 0;
	const slow = pooled(async (prompt) => { running += 1; most = Math.max(most, running); await new Promise((done) => setTimeout(done, 1)); running -= 1; return prompt; }, 3);
	assert.deepEqual(await Promise.all(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((prompt) => slow(prompt))), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
	assert.equal(most, 3);
});

test('every answer the grader is asked about gets its own help question, in the tutor\'s words before it', async () => {
	const gold = await loadGold();
	const questions = await helpQuestions(gold);
	const asked = helpItems(gold);
	assert.ok(asked.size > 0);
	const { items } = await gradeGold(async () => { throw new Error('not called'); }, [], 1);
	assert.deepEqual(items, []);
	for (const conversation of gold) {
		let ordinal = 0;
		for (const [index, turn] of conversation.turns.entries()) {
			if (turn.role !== 'learner') continue;
			ordinal += 1;
			const id = `${conversation.id}#${ordinal}`;
			if (!asked.has(id)) continue;
			assert.ok(turn.gold.answer && turn.gold.kind !== 'placement');
			const before = conversation.turns[index - 1];
			assert(before?.role === 'tutor');
			assert.ok(questions[id]?.includes(before.text.slice(0, 40)), `${id} has the wrong help question`);
			assert.ok(!helpPrompt(questions[id]!).includes(turn.text), `${id}: the help check must not see the answer`);
		}
	}
});

const roomed = async () => (await loadGold()).filter(({ id }) => id.startsWith('gold-room-tokens'));
/** A grader that calls every answer right and unaided: it credits helped answers as the learner's own. */
const generous = async (prompt: string) => JSON.stringify({ roomId: /must be "([^"]+)"/u.exec(prompt)?.[1] ?? 'tokens', kind: 'explain', unprompted: true, aided: false, result: 'correct' });

test('a pair takes the result from one and help from the other, and every answer with no usable grade is a mistake', async () => {
	const conversations = practised(await roomed());
	const graded = await gradeGold(generous, conversations, 1, true);
	// A grader that never sees help. A run takes help from the labels now, so it is put in by hand.
	const items = graded.items.map((item) => ({ ...item, judgments: item.judgments.map((judgment) => judgment.check ? { ...judgment, check: { ...judgment.check, aided: false, seenHelp: false } } : judgment) }));
	const alone = score(items, conversations);
	assert.ok(alone.wrongCredit > 0);
	assert.equal(alone.falseHelp, 0);
	const all = new Set(items.map(({ id }) => id));
	const pair = (says: (item: Items[number]) => boolean | 'unreadable') => score(pairItems(items,
		JSON.parse(JSON.stringify(Object.fromEntries(items.map((item) => [item.id, [says(item)]])))) as HelpAnswers, all), conversations);
	const truth = pair((item) => item.gold.answer && item.gold.aided);
	assert.ok(truth.wrongCredit < alone.wrongCredit);
	assert.equal(truth.lost, 0);
	assert.ok(pair(() => true).falseHelp > 0);
	const unread = pair(() => 'unreadable');
	assert.deepEqual([unread.lost, unread.mistakes], [unread.answers, unread.answers], 'a help reply that could not be read loses the grade, also after it was saved');
	const failed = score((await gradeGold(async () => 'not json', conversations, 1, true)).items, conversations);
	assert.equal(failed.lost, failed.answers, 'so does a grade that could not be read');
	assert.equal(failed.unanswered, 0);
	const refused = score((await gradeGold(async () => { throw new LimitReached('limit'); }, conversations, 1, true)).items, conversations);
	assert.match(creditLine('stopped', refused), /INCOMPLETE, do not rank/u, 'a call that never came back is not the model\'s mistake');
	assert.ok(!creditLine('done', alone).includes('INCOMPLETE'));
});

test('a pair is not ranked when an unreadable help reply takes a right grade that later answers rest on', async () => {
	const conversations = (await loadGold()).filter(({ id }) => id === 'gold-room-agent-loop-01');
	const { items } = await gradeGold(generous, conversations, 1, true);
	const asked = new Set(items.map(({ id }) => id));
	const help = (lost: number) => Object.fromEntries(items.map(({ id }, at) => [id, [at === lost ? 'unreadable' as const : false]]));
	assert.equal(losesRightGrade(items, help(1), asked), items[1]!.judgments[0]!.check?.result === 'correct');
	assert.equal(items[1]!.judgments[0]!.check?.result, 'correct');
	assert.equal(losesRightGrade(items, help(items.length - 1), asked), false, 'nothing rests on the last answer');
	assert.equal(losesRightGrade(items, help(-1), asked), false);
});

test('first-chat answers cost no grader or help call and count nowhere', async () => {
	const gold = await loadGold();
	const unseen = await loadGold(unseenDirectory);
	assert.deepEqual([unseen.length, practised(unseen).length], [26, 20], 'a conversation that is only a first chat is not graded');
	const mixed = practised(gold).filter(({ turns }) => turns.some((turn) => turn.role === 'learner' && turn.gold.answer && turn.gold.kind === 'placement'));
	assert.ok(mixed.length > 0);
	const prompts: string[] = [];
	const { items } = await gradeGold(async (prompt) => { prompts.push(prompt); return 'not json'; }, mixed, 1, true);
	const placed = items.filter(({ gold: { answer, ...rest } }) => answer && 'kind' in rest && rest.kind === 'placement');
	assert.ok(placed.every(({ judgments }) => judgments[0]?.outcome === 'unasked'));
	for (const { text } of placed) assert.ok(!prompts.some((prompt) => prompt.split('\n"""\n').at(-1)?.includes(text)), 'a placement answer was graded');
	assert.equal(score(items, mixed).answers, items.filter(({ gold: label }) => label.answer).length - placed.length);
	assert.ok(placed.every(({ id }) => !helpItems(mixed).has(id)));
});

/** One conversation with a hand-made grade for each answer: the room, whether it had help, and the turn. */
function sitting(answers: { room: string; labelled: boolean; graded: boolean }[]) {
	const check = (at: number, room: string, aided: boolean) => ({ roomId: room, kind: 'explain', unprompted: false, aided, result: 'correct', response: 'free',
		id: `check-${at}`, submissionId: String(at + 1), callId: 'gold', turn: at, at: new Date(Date.UTC(2026, 0, 1 + at)).toISOString() });
	const gold = (room: string, aided: boolean) => ({ answer: true, roomId: room, kind: 'explain', unprompted: false, aided, result: 'correct', response: 'free' });
	const conversations = [{ id: 'c', goldChecks: answers.map(({ room, labelled }, at) => check(at, room, labelled)) }];
	const items = answers.map(({ room, labelled, graded }, at) => ({ id: `c#${at + 1}`, conversation: 'c', turn: at + 1, gold: gold(room, labelled), judgments: [{ outcome: 'recorded', check: check(at, room, graded) }] }));
	return score(items as unknown as Items, conversations as unknown as Parameters<typeof score>[1]);
}

test('help reaches later answers in the same room as it does in the app, on the labels and the grades alike', () => {
	const a = { room: 'a', labelled: false, graded: false };
	const helped = { room: 'a', labelled: true, graded: true };
	assert.equal(sitting([helped, a]).mistakes, 0, 'the answer after help is helped on both sides');
	const missed = sitting([{ ...helped, graded: false }, a]);
	assert.equal(missed.wrongCredit, 2, 'help the grader missed also credits the answer after it');
	const invented = sitting([{ ...a, graded: true }, a]);
	assert.equal(invented.falseHelp, 2, 'help it invented also takes the answer after it');
	const other = { ...a, room: 'b' };
	assert.equal(sitting([{ ...a, graded: true }, other]).falseHelp, 1, 'help on one room does not reach another');
	const away = sitting([{ ...a, graded: true }, other, other, other, other, a]);
	assert.equal(away.falseHelp, 1, 'help is over once another room came between and enough turns passed');
});

test('two setups are compared by conversation, with an interval that is the same every time', () => {
	const base = { a: 3, b: 1, c: 0, d: 2 };
	const better = { a: 1, b: 0, c: 0, d: 2 };
	assert.deepEqual(against(base, base), { change: 0, better: 0, worse: 0, low: 0, high: 0 });
	const gap = against(base, better);
	assert.deepEqual([gap.change, gap.better, gap.worse], [-3, 2, 0]);
	assert.ok(gap.low <= gap.change && gap.change <= gap.high);
	assert.deepEqual(against(base, better), gap);
});

test('the drafter\'s mistakes are counted by chat: each credit not earned, and each right answer not placed', () => {
	const placed = (turn: number, roomId: string, result: 'correct' | 'partial') => ({ turn, roomId, room: roomId, canDo: '', result });
	const chat = { id: 'x', exchanges: [], answers: [{ turn: 1, right: false }, { turn: 2, right: true }, { turn: 3, right: true }] };
	const runs = [{ chat: 'x', repeat: 1, outcome: 'drawn' as const, placed: [placed(1, 'a', 'correct'), placed(1, 'b', 'correct'), placed(2, 'a', 'correct'), placed(3, 'a', 'partial')] }];
	assert.deepEqual(drafterGroups({ runs, counts: {} as never }, [chat]), { x: 3 });
});

test('a tutor setup that missed a conversation is not ranked, and no key reaches the log', () => {
	const result = (scenario: string, status: 'pass' | 'fail') => ({ scenario, run: 1, turns: [], checks: [{ check: 'turn-completed' as const, status }] });
	assert.match(tutorLine('a', { spent: 1, results: [result('one', 'pass'), result('two', 'fail')] }, ['one', 'two'], 1), /clean 1\/2, 0 with a skipped check \| one 1\/1, two 0\/1$/u);
	assert.match(tutorLine('a', { spent: 1, results: [result('one', 'pass')] }, ['one', 'two'], 1), /INCOMPLETE, do not rank: 1 conversation/u);
	assert.match(tutorLine('a', { spent: 1, results: [result('one', 'pass'), result('one', 'pass')] }, ['one', 'two'], 1), /INCOMPLETE/u, 'a repeat does not stand in for a missing one');
	const turn = (over: object) => ({ ...result('one', 'pass'), turns: [over] }) as unknown as ReturnType<typeof result>;
	for (const over of [{ error: 'turn failed provider status 529 after 9 ms' }, { judged: '{"error":true}' }, { judged: '{"grade":"failed"}' }, { outcome: 'timeout' }]) assert.match(tutorLine('a', { spent: 1, results: [turn(over)] }, ['one'], 1), /INCOMPLETE.*1 broken/u);
	assert.match(tutorLine('a', { spent: 1, results: [{ ...result('one', 'pass'), checks: [{ check: 'scenario-ran', status: 'fail' }] }] }, ['one'], 1), /INCOMPLETE/u);
	const text = scrub('HTTP 401: sk-ant-synthetic and sk-openai-synthetic', { ANTHROPIC_API_KEY: 'sk-ant-synthetic', JON_LOCAL_API_KEY: ' sk-openai-synthetic ' });
	assert.equal(text, 'HTTP 401: [redacted] and [redacted]');
});

test('the unseen set loads, shares no conversation or room question with the gold set, and has help questions of its own', async () => {
	const unseen = await loadGold(unseenDirectory);
	const gold = await loadGold();
	const asked = (set: typeof gold) => new Set(set.flatMap(({ turns }) => turns.flatMap((turn) => turn.role === 'learner' && turn.step?.kind === 'room-next' && 'open' in turn.step ? [turn.step.open.question] : [])));
	assert.deepEqual([...asked(unseen)].filter((question) => asked(gold).has(question)), []);
	const answers = unseen.flatMap(({ turns }) => turns.flatMap((turn) => turn.role === 'learner' && turn.gold.answer && turn.gold.kind !== 'placement' ? [turn] : []));
	assert.ok(Object.keys(await helpQuestions(unseen)).length >= answers.length);
	assert.equal(placementChatsOf(unseen).length, 6);
});
