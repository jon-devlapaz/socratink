import assert from 'node:assert/strict';
import test from 'node:test';
import { placementChatsOf } from './draft-placements.ts';
import { against, creditLine, graderItems, markedItems, pairItems, score } from './role-score.ts';
import { gradeGold, loadGold, unseenDirectory } from './skill-map-gold.ts';
import { helpPrompt, helpQuestions, parseRoles, parseScenarios, parseSetups, pooled, scrub, tutorLine } from './role-sweep.ts';
import { budget, callEstimate, dollars, LimitReached } from './spend.ts';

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
	assert.equal(dollars('a-model-with-no-price', { input: 1_000_000, output: 0 }), 8, 'an unknown model counts as the dearest');
	assert.ok(callEstimate('claude-sonnet-5-5', 'x'.repeat(30_000)) >= 0.08);
});

test('a failed call is tried four times in all, and no more than the pool size runs at once', async () => {
	let calls = 0;
	await assert.rejects(pooled(async () => { calls += 1; throw new Error('overloaded'); }, 1, async () => {})('x'), /overloaded/u);
	assert.equal(calls, 4);
	let running = 0;
	let most = 0;
	const slow = pooled(async (prompt) => { running += 1; most = Math.max(most, running); await new Promise((done) => setTimeout(done, 1)); running -= 1; return prompt; }, 3);
	assert.deepEqual(await Promise.all(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(slow)), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
	assert.equal(most, 3);
});

test('every answer the grader is asked about gets its own help question, in the tutor\'s words before it', async () => {
	const gold = await loadGold();
	const questions = await helpQuestions(gold);
	const marked = markedItems(gold);
	const { items } = await gradeGold(async () => { throw new Error('not called'); }, [], 1);
	assert.deepEqual(items, []);
	for (const conversation of gold) {
		let ordinal = 0;
		for (const [index, turn] of conversation.turns.entries()) {
			if (turn.role !== 'learner') continue;
			ordinal += 1;
			const id = `${conversation.id}#${ordinal}`;
			if (!turn.gold.answer || turn.gold.kind === 'placement' || marked.has(id)) continue;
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
	const { items } = await gradeGold(generous, await roomed(), 1);
	const alone = score(items);
	const notRight = items.filter(({ gold }) => gold.answer && gold.result !== 'correct').length;
	assert.ok(alone.wrongCredit > notRight);
	const pair = (says: (item: typeof items[number]) => boolean | undefined) => score(pairItems(items, Object.fromEntries(items.map((item) => [item.id, [says(item)]])), new Set()));
	const truth = pair((item) => item.gold.answer && item.gold.aided);
	assert.deepEqual([truth.wrongCredit, truth.falseHelp, truth.lost, truth.mistakes], [notRight, 0, 0, notRight], 'what is left is an answer that is not right, called right');
	assert.ok(pair(() => true).falseHelp > 0);
	const unread = pair(() => undefined);
	assert.deepEqual([unread.lost, unread.mistakes], [unread.answers, unread.answers], 'a help reply that could not be read loses the grade');
	const failed = score((await gradeGold(async () => 'not json', await roomed(), 1)).items);
	assert.equal(failed.lost, failed.answers, 'so does a grade that could not be read');
	assert.equal(failed.unanswered, 0);
	const refused = score((await gradeGold(async () => { throw new LimitReached('limit'); }, await roomed(), 1)).items);
	assert.match(creditLine('stopped', refused), /INCOMPLETE, do not rank/u, 'a call that never came back is not the model\'s mistake');
	assert.ok(!creditLine('whole', alone).includes('INCOMPLETE'));
});

test('help that code saw counts as help, as it does for the learner, whatever the model says', async () => {
	const { items } = await gradeGold(generous, await roomed(), 1);
	const seen = items.map((item) => ({ ...item, judgments: item.judgments.map((judgment) => judgment.check ? { ...judgment, check: { ...judgment.check, aided: false, seenHelp: true } } : judgment) }));
	const total = score(seen);
	assert.equal(total.wrongCredit, items.filter(({ gold }) => gold.answer && gold.result !== 'correct').length);
	assert.equal(total.falseHelp, items.filter(({ gold }) => gold.answer && gold.result === 'correct' && !gold.aided).length);
	assert.deepEqual(score(pairItems(seen, Object.fromEntries(seen.map((item) => [item.id, [false]])), new Set())), total);
});

test('a grader is not scored on first-chat answers, which the map drafter places', async () => {
	const { items } = await gradeGold(async () => 'not json', (await loadGold()).filter(({ id }) => id === 'gold-recursion-01'), 1);
	assert.ok(items.some(({ gold }) => gold.answer && gold.kind === 'placement'));
	assert.ok(graderItems(items).every(({ gold }) => !gold.answer || gold.kind !== 'placement'));
	assert.equal(score(items).answers, graderItems(items).filter(({ gold }) => gold.answer).length);
});

test('two setups are compared by conversation, with an interval that is the same every time', async () => {
	const { items } = await gradeGold(generous, await roomed(), 1);
	const base = score(items);
	const better = score(pairItems(items, Object.fromEntries(items.map((item) => [item.id, [item.gold.answer && item.gold.aided]])), new Set()));
	assert.deepEqual(against(base, base), { change: 0, better: 0, worse: 0, low: 0, high: 0 });
	const gap = against(base, better);
	assert.equal(gap.change, better.mistakes - base.mistakes);
	assert.ok(gap.better > 0 && gap.worse === 0 && gap.low <= gap.change && gap.change <= gap.high);
	assert.deepEqual(against(base, better), gap);
});

test('a tutor setup that missed a conversation is not ranked, and no key reaches the log', () => {
	const result = (scenario: string, status: 'pass' | 'fail') => ({ scenario, run: 1, turns: [], checks: [{ check: 'turn-completed' as const, status }] });
	assert.match(tutorLine('a', { spent: 1, results: [result('one', 'pass'), result('two', 'fail')] }, ['one', 'two'], 1), /clean 1\/2, 0 with a skipped check \| one 1\/1, two 0\/1$/u);
	assert.match(tutorLine('a', { spent: 1, results: [result('one', 'pass')] }, ['one', 'two'], 1), /INCOMPLETE, do not rank: 1 conversation/u);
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
