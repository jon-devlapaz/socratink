import assert from 'node:assert/strict';
import test from 'node:test';
import { placementChatsOf } from './draft-placements.ts';
import { creditCounts, gradeGold, loadGold, unseenDirectory } from './skill-map-gold.ts';
import { budget, creditLine, dollars, helpPrompt, helpQuestions, markedItems, pairItems, parseRoles, parseSetups, pooled } from './role-sweep.ts';

test('all means every model at every effort, the live setup always runs, and an unknown setup or role is refused', () => {
	const all = parseSetups('all');
	assert.equal(all.length, 21);
	assert.equal(all[0]?.name, 'claude-sonnet-5-5@low');
	assert.deepEqual(parseSetups('claude-opus-5-6@high').map(({ name }) => name), ['claude-sonnet-5-5@low', 'claude-opus-5-6@high']);
	for (const bad of ['claude-opus-5-6', 'claude-opus-5-6@max', 'other@low', 'claude-opus-5-6@low@low']) assert.throws(() => parseSetups(bad), /Unknown setup/u);
	assert.deepEqual(parseRoles('help,grader'), ['grader', 'help']);
	for (const bad of ['', 'grader,judge']) assert.throws(() => parseRoles(bad), /Name the roles/u);
});

test('no call starts once the limit is spent, retries included', async () => {
	const spend = budget(1);
	let calls = 0;
	const complete = pooled(async () => { calls += 1; spend.add(1); throw new Error('overloaded'); }, 2, spend.check, async () => {});
	await assert.rejects(complete('one'), /reached its limit of \$1/u);
	await assert.rejects(complete('two'), /reached its limit/u);
	assert.equal(calls, 1);
	assert.equal(dollars('claude-sonnet-5-5', { input: 1_000_000, output: 100_000, cacheRead: 0, cacheWrite: 0 }), 3);
});

test('a failed call is tried four times in all, and no more than the pool size runs at once', async () => {
	let calls = 0;
	await assert.rejects(pooled(async () => { calls += 1; throw new Error('overloaded'); }, 1, () => {}, async () => {})('x'), /overloaded/u);
	assert.equal(calls, 4);
	let running = 0;
	let most = 0;
	const slow = pooled(async (prompt) => { running += 1; most = Math.max(most, running); await new Promise((done) => setTimeout(done, 1)); running -= 1; return prompt; }, 3, () => {});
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

test('a pair takes the result from one and help from the other, and a perfect pair has no wrong credit and no false help', async () => {
	const gold = await loadGold();
	const roomed = gold.filter(({ id }) => id.startsWith('gold-room-tokens'));
	// A grader that calls every answer right and unaided: it credits helped answers as the learner's own.
	const { items } = await gradeGold(async (prompt) => JSON.stringify({ roomId: /must be "([^"]+)"/u.exec(prompt)?.[1] ?? 'tokens', kind: 'explain', unprompted: true, aided: false, result: 'correct' }), roomed, 1);
	assert.ok(creditCounts(items).wrongCredit > 0);
	const truth = Object.fromEntries(items.map((item) => [item.id, [item.gold.answer && item.gold.aided]]));
	const paired = creditCounts(pairItems(items, truth, markedItems(roomed)));
	// What is left is the grader's own fault: an answer that is not right, called right.
	const notRight = items.filter(({ gold: label }) => label.answer && label.result !== 'correct').length;
	assert.deepEqual([paired.wrongCredit, paired.falseHelp], [notRight, 0]);
	const invented = Object.fromEntries(items.map((item) => [item.id, [true]]));
	assert.ok(creditCounts(pairItems(items, invented, new Set())).falseHelp > 0);
	const unread = creditCounts(pairItems(items, {}, new Set()));
	assert.equal(unread.judged, 0, 'a help reply that could not be read leaves no usable grade');
	assert.match(creditLine('pair', items), /wrong credit +\d+ \| false help +0\/\d+/u);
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
