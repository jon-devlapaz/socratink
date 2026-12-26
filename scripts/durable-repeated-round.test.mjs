import assert from 'node:assert/strict';
import test from 'node:test';
import { finish, finishTool, chunk, fixture, until } from './durable-engine-fixture.mjs';
import { openEngine } from '../src/server/durable/engine.ts';

// The tutor writes its reply, calls its mark, is asked to go on, and writes the same reply again. Three of eight simulated
// visitors saw a reply printed twice (prod, 2026-12-26); `card` and `hint` are their texts. Failure cases: both copies stay;
// the copy that goes is the one with the correction (Fable's audit of PR 678); words that go on are lost.
const card = `Your answer doesn't hold as the simplest case. "It just hands that number back" works for a one-number list, but that list isn't the simplest one. Your second sentence shows why. So the stopping point is one step smaller than the case you named.`;
const hint = `Finding the file is one way the search can stop, so keep it in mind. But a search doesn't always find the file. Picture a folder that has no folders inside it and doesn't hold the file. The function still has to decide what to do there.`;
const rule = 'So the function returns -1 when the list is empty, and that is where it stops. Every other list hands on `items[:1]` and then waits for the call inside it.';
const next = 'Now try it with an empty list and say what comes back.';

async function settledReply(writes) {
	let shown;
	await fixture(async ({ responses, options }) => {
		const engine = await openEngine({ ...options, keepAlive: () => {} });
		const id = 'learner:repeated-round';
		try {
			await engine.submit(id, 'A list with one number, I think.');
			for (const [at, text] of writes.entries()) {
				await until(async () => responses.length, (count) => count === at + 1);
				if (at === writes.length - 1) finish(responses[at], text);
				else { chunk(responses[at], { content: text }); finishTool(responses[at], 'mark_reveal', { kind: 'partial', target: 'Base case' }); }
			}
			await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
			shown = (await engine.snapshot(id)).messages.find((entry) => entry.role === 'assistant').text;
		} finally { await engine.close(); }
	});
	return shown;
}

for (const [name, first, second] of [
	['the same words exactly', card, card],
	['one phrase turned', card, card.replace("that list isn't the simplest one", "that isn't the simplest list")],
	['another joining word', hint, hint.replace("But a search doesn't always find the file.", "A search doesn't always find the file, though.")],
	['a corrected sign', rule, rule.replace('-1', '1')],
	['a corrected slice', rule, rule.replace('[:1]', '[1:]')],
]) test(`a reply written again after the mark shows once, as last written: ${name}`, async () => {
	assert.equal(await settledReply([first, second]), second);
});

test('a reply written three times shows once', async () => {
	assert.equal(await settledReply([card, card, card.replace('So the', 'The')]), card.replace('So the', 'The'));
});

for (const [name, first, second] of [
	['words that go on', card, next],
	['the first half again, with the rest left out', `${card} ${hint}`, card],
	['a corrected number', rule, rule.replace('-1', '0')],
	['a short correction', 'It returns 1 there.', 'It returns 0 there.'],
	['the next step of a worked example', 'When f(3) runs, it prints 3, then calls f(2) and waits for f(2) to come back before it can finish its own line.', 'When f(2) runs, it prints 2, then calls f(1) and waits for f(1) to come back before it can finish its own line.'],
]) test(`a round after the mark that is not the reply again stays: ${name}`, async () => {
	assert.equal(await settledReply([first, second]), `${first}\n\n${second}`);
});

test('while it is written, the same reply stays back, and words that turn out new show whole', async () => fixture(async ({ responses, options }) => {
	const engine = await openEngine({ ...options, keepAlive: () => {} });
	const id = 'learner:repeated-live';
	const shows = (text) => until(async () => (await engine.snapshot(id)).messages.find((entry) => entry.role === 'assistant')?.text, (value) => value === text);
	try {
		await engine.submit(id, 'A list with one number, I think.');
		await until(async () => responses.length, (count) => count === 1);
		chunk(responses[0], { content: card });
		finishTool(responses[0], 'mark_reveal', { kind: 'partial', target: 'Base case' });
		await until(async () => responses.length, (count) => count === 2);
		chunk(responses[1], { content: card.slice(0, 33) });
		await new Promise((resolve) => setTimeout(resolve, 100));
		await shows(card);
		chunk(responses[1], { content: 'for me yet.' });
		await shows(`${card}\n\n${card.slice(0, 33)}for me yet.`);
		finish(responses[1], '');
	} finally { await engine.close(); }
}));
