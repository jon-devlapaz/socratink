import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { Hono } from 'hono';
import { curatedById, sittingChecks } from '../src/learning/curated-maps.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { mountTutorTry, plain } from '../src/server/tutor-try.ts';

/** One model on this machine for all three jobs. The model's name says which job a call is. */
async function openModels() {
	const seen = [];
	const says = { today: 'TODAY says it is **partly** there.', short: 'SHORT says it is partly there.' };
	let grade = 'correct';
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { model, messages } = JSON.parse(body);
		seen.push({ model, text: JSON.stringify(messages) });
		const content = model === 'grader' ? JSON.stringify({ roomId: 'call-stack', kind: 'explain', unprompted: false, aided: false, result: grade }) : says[model];
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		for (const [delta, finish] of [[{ role: 'assistant', content }, null], [{}, 'stop']]) response.write(`data: ${JSON.stringify({ id: 's', model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const config = (modelId) => ({ provider: 'jon-local', modelId, apiKey: 'none', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, contextWindow: 128_000, maxTokens: 4096 });
	return { seen, grade: (next) => { grade = next; }, models: async () => ({ today: config('today'), short: config('short'), grader: config('grader') }),
		close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

test('the whole try: picks go on from the picked reply, names stay on the server until the guess, and each tutor gets one room', { timeout: 60_000 }, async () => {
	const local = await openModels();
	const app = new Hono();
	const store = createSqliteRoomLabStore(':memory:');
	mountTutorTry(app, { store, models: local.models, leastMs: 0 });
	const raw = [];
	const send = async (body, id = 'jon:tutor-try') => {
		const response = await app.request(`/${encodeURIComponent(id)}/tutor-try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
		const text = await response.text();
		raw.push(text);
		const view = JSON.parse(text);
		assert.ok(!view.failed, 'a reply came');
		return view;
	};
	const shortOf = (view) => view.room.waiting.replies.findIndex((reply) => reply.startsWith('SHORT'));
	const say = (view, text) => send({ action: 'say', text, turn: view.room.turns.length });
	try {
		assert.ok((await send({ action: 'open' }, 'jon:other')).error);
		assert.equal((await send({ action: 'open' })).step, 1);
		const checks = sittingChecks(curatedById('recursion').checks.get('call-stack'));
		let view = await send({ action: 'choose', topic: 'recursion', room: 'call-stack' });
		assert.equal(view.room.question, checks[0].prompt);
		// A hint uses up no try. A half-right first try keeps the question open, and a second one closes it.
		local.grade('partial');
		view = await say(view, 'Can I get a hint?');
		assert.equal(view.room.waiting.replies.length, 2);
		assert.ok(view.room.waiting.replies.every((reply) => !reply.includes('*')), 'both are plain text');
		view = await send({ action: 'pick', which: shortOf(view) });
		assert.equal(view.room.q, 0);
		view = await say(view, 'they pile up');
		view = await send({ action: 'pick', which: shortOf(view) });
		assert.equal(view.room.q, 0);
		view = await say(view, 'they pile up in order');
		assert.ok(local.seen.filter(({ model }) => model === 'today').at(-1).text.includes('SHORT says'), 'today\'s tutor is played on from the short one\'s reply');
		view = await send({ action: 'pick', which: shortOf(view) });
		assert.equal(view.room.q, 1);
		local.grade('correct');
		while (!view.room.done) {
			view = await say(view, 'each call waits for the one above it');
			view = await send({ action: 'pick', which: shortOf(view) });
		}
		assert.equal((await send({ action: 'step-two', topic: 'base-rates' })).step, 1, 'one room is not enough');
		// The stand-in grader names one room only, so the other rooms are given up.
		const giveUp = async (opened, number) => {
			let now = opened;
			while (now.number === number && !now.room.done) {
				now = await say(now, "I don't know yet");
				if (now.step === 1) now = await send({ action: 'pick', which: 'same' });
				else if (now.room.turns.at(-1)?.seeIt) now = await send({ action: 'see-it' });
			}
			return now;
		};
		await giveUp(await send({ action: 'choose', topic: 'recursion', room: 'base-case' }), 2);
		const calls = local.seen.length;
		view = await send({ action: 'step-two', topic: 'base-rates' });
		assert.equal(view.step, 2);
		view = await giveUp(view, 1);
		assert.ok(view.room.done);
		view = await send({ action: 'next-room' });
		assert.equal(view.number, 2);
		await giveUp(view, 2);
		assert.deepEqual([...new Set(local.seen.slice(calls).map(({ model }) => model))].sort(), ['short', 'today']);
		view = await send({ action: 'to-end' });
		assert.equal(view.step, 3);
		assert.ok(raw.every((text) => !/Opus|Sonnet|"tutor":"(?:today|short)"/u.test(text)), 'no name before the guess');
		view = await send({ action: 'guess', first: 1, keep: 2, why: 'clearer' });
		assert.match(JSON.stringify(view.result.pair), /Opus 5\.6/u);
		assert.ok(view.result.same > 0 && view.result.short > 0);
	} finally { await local.close(); await store.close(); }
});

test('Markdown marks go, and the words, sums and line breaks stay', () => {
	assert.equal(plain('**Yes.** `f(2)` is *open*.\n\n- one\n- two\n\n2 * 3 * 4'), 'Yes. f(2) is open.\n\n• one\n• two\n\n2 * 3 * 4');
});
