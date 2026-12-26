import assert from 'node:assert/strict';
import test from 'node:test';
import { finish, finishTool, chunk, fixture, until } from './durable-engine-fixture.mjs';
import { openEngine } from '../src/server/durable/engine.ts';

// The tutor writes its reply, calls its mark, is asked to go on, and writes the same reply again. Three of eight simulated
// visitors saw a reply printed twice (prod, 2026-12-26); the first two cases are their texts.
const card = `Your answer doesn't hold as the simplest case. "It just hands that number back" works for a one-number list, but that list isn't the simplest one. Your second sentence shows why. So the stopping point is one step smaller than the case you named.`;
const hint = `Finding the file is one way the search can stop, so keep it in mind. But a search doesn't always find the file. Picture a folder that has no folders inside it and doesn't hold the file. The function still has to decide what to do there.`;
const code = 'The step is wrong. It should make the problem smaller each time, like this: `return n * fact(n + 1)`.';
for (const [name, first, second, shown] of [
	['the same words with one phrase turned', card, card.replace("that list isn't the simplest one", "that isn't the simplest list"), card],
	['the same words with another joining word', hint, hint.replace("But a search doesn't always find the file.", "A search doesn't always find the file, though."), hint],
	['the same words exactly', card, card, card],
	['a corrected sign in code', code, code.replace('n + 1', 'n - 1'), undefined],
	['a corrected number', 'An empty list has no items to add, so the function returns 1 there.', 'An empty list has no items to add, so the function returns 0 there.', undefined],
	['a "not" put in', 'The function is called again when the list is empty, and that is the end.', 'The function is not called again when the list is empty, and that is the end.', undefined],
	['a "not" taken out', 'The function is not called again when the list is empty, and that is the end.', 'The function is called again when the list is empty, and that is the end.', undefined],
	['words that go on', card, 'Try it with an empty list and say what comes back.', undefined],
]) {
	test(`a round after the mark: ${name} is ${shown ? 'shown once, also while it is written' : 'shown'}`, async () => fixture(async ({ responses, options }) => {
		const engine = await openEngine({ ...options, keepAlive: () => {} });
		const id = 'learner:repeated-round';
		const reply = async () => (await engine.snapshot(id)).messages.find((entry) => entry.role === 'assistant')?.text;
		try {
			await engine.submit(id, 'A list with one number, I think.');
			await until(async () => responses.length, (count) => count === 1);
			chunk(responses[0], { content: first });
			finishTool(responses[0], 'mark_reveal', { kind: 'partial', target: 'Base case' });
			await until(async () => responses.length, (count) => count === 2);
			if (shown) {
				// Cut inside words, as a provider sends them.
				for (const part of [second.slice(0, 3), second.slice(3, 21), second.slice(21, 131)]) {
					chunk(responses[1], { content: part });
					await new Promise((resolve) => setTimeout(resolve, 60));
					assert.equal(await reply(), shown, 'nothing of it flashes by');
				}
				finish(responses[1], second.slice(131));
			} else finish(responses[1], second);
			await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
			assert.equal(await reply(), shown ?? `${first}\n\n${second}`);
		} finally { await engine.close(); }
	}));
}
