import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { goalsConversation } from '../src/config/chat-wire.ts';
import { mountGoalsRoute } from '../src/server/goals-route.ts';

// Failure cases: a goal the page does not support is offered; a page sent under another id is read; a failed, garbled or
// slow reply fails the request; one learner reads page after page without end.
const id = goalsConversation('learner-goals');
const text = 'Osmosis moves water\nacross a membrane, toward the side with more dissolved in it. Cells swell in fresh water because it’s less salty than they are.';
const page = { id: '00000000-0000-4000-8000-000000000001', name: 'Chapter 5.pdf', text };
const line = (goal, quote) => JSON.stringify({ goal, quote });

function open(complete, options = {}) {
	const asked = [];
	const app = new Hono();
	mountGoalsRoute(app, { ...options, modelFor: async (conversation, tutor) => { asked.push({ conversation, tutor }); return { complete }; } });
	const post = (body, to = id) => app.request(`/${encodeURIComponent(to)}/goals`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	return { asked, post };
}

test('only goals that rest on a line of the page are offered, whatever its line breaks and quote marks', async () => {
	const prompts = [];
	const { asked, post } = open(async (prompt) => { prompts.push(prompt); return ['Here you go:',
		line('Explain which way water moves', 'Osmosis moves water across a membrane'),
		line('Know why salt kills slugs', 'Salt draws the water out of a slug.'),
		line('Explain why a cell swells', 'Cells swell in fresh water because it\'s less salty'),
		line('Explain why a cell swells', 'Cells swell in fresh water because it\'s less salty'),
		line('Decide', 'water'),
		line('Understand '.repeat(9), 'Osmosis moves water across a membrane')].join('\n'); });
	const response = await post({ page, tutor: 'b' });
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), { goals: ['Explain which way water moves', 'Explain why a cell swells'],
		lines: ['Osmosis moves water across a membrane', 'Cells swell in fresh water because it\'s less salty'] });
	assert.deepEqual(asked, [{ conversation: id, tutor: 'b' }]);
	assert.ok(prompts[0].includes(text));
});

test('a goal is not offered when its line is one the page calls false, or one the goal already gives away', async () => {
	const myths = 'Many people think heavy things fall faster than light ones. That is a myth. In a vacuum a feather and a hammer land together because gravity speeds both up equally.';
	const refuted = line('Explain why heavy things drop sooner', 'Many people think heavy things fall faster than light ones.');
	const cut = line('Know when weight decides a race', 'heavy things fall faster than light ones');
	const given = line('Explain why a feather and a hammer land together', 'In a vacuum a feather and a hammer land together');
	const good = line('Explain what decides how fast things drop', 'In a vacuum a feather and a hammer land together because gravity speeds both up equally.');
	const offered = async (on, ...lines) => {
		const response = await open(async () => lines.join('\n')).post({ page: { ...page, text: on } });
		return [response.status, (await response.json()).goals];
	};
	assert.deepEqual(await offered(myths, refuted, cut, given, good), [200, ['Explain what decides how fast things drop']]);
	// The page's own line breaks end a sentence, so a quote that runs a heading or a list into the claim still finds the denial.
	for (const [on, quote] of [
		['Falling objects\nHeavy objects always fall faster than light ones. That is a myth.', 'Falling objects\nHeavy objects always fall faster than light ones.'],
		['Falling objects\nHeavy objects always fall faster than light ones. That is a myth.', 'Falling objects Heavy objects always fall'],
		['Heavy objects always fall faster than light ones\n— even in a vacuum. That is a myth.', 'Heavy objects always fall faster than light ones'],
		['- A feather drifts down.\n- Heavy objects always fall faster\n- False.', '- A feather drifts down. - Heavy objects always fall faster'],
	]) assert.deepEqual(await offered(on, line('Explain how weight affects a drop', quote)), [200, []], quote);
	// The same last sentence denied somewhere else says nothing about this passage.
	assert.deepEqual(await offered('Drop a hammer and a feather in a vacuum. Both land together.\nDrop them in air. Both land together. False.',
		line('Explain how weight affects a drop', 'Drop a hammer and a feather in a vacuum. Both land together.')), [200, ['Explain how weight affects a drop']]);
	// The page was read; it only had nothing safe to offer.
	assert.deepEqual(await offered(myths, refuted, given), [200, []]);
});

test('a page with no ideas in it offers no goals, and a failed or garbled reply says it was not read', async () => {
	const none = await open(async () => '{"none":true}').post({ page });
	assert.deepEqual([none.status, await none.json()], [200, { goals: [], lines: [] }]);
	for (const complete of [async () => { throw new Error('down'); }, async () => 'no json\nnull']) {
		assert.equal((await open(complete).post({ page })).status, 503);
	}
});

test('a slow read stops the model call itself', async (t) => {
	// The route's own deadline does not hold Node open.
	const open = setTimeout(() => {}, 5_000);
	t.after(() => clearTimeout(open));
	let signal;
	const app = new Hono();
	mountGoalsRoute(app, { readWithinMs: 30, modelFor: async (_id, _tutor, stop) => { signal = stop; return { complete: () => new Promise(() => {}) }; } });
	const response = await app.request(`/${encodeURIComponent(id)}/goals`, { method: 'POST', body: JSON.stringify({ page }) });
	assert.deepEqual([response.status, signal.aborted], [503, true]);
});

test('learners share four reads at once, so new guests cannot start any number of them', async () => {
	const waiting = [];
	const { post } = open(() => new Promise((resolve) => { waiting.push(resolve); }));
	const first = [1, 2, 3, 4].map((each) => post({ page }, goalsConversation(`guest-${each}`)));
	while (waiting.length < 4) await new Promise(setImmediate);
	assert.equal((await post({ page }, goalsConversation('guest-5'))).status, 429);
	for (const answer of waiting) answer('{"none":true}');
	await Promise.all(first);
	const next = post({ page }, goalsConversation('guest-5'));
	while (waiting.length < 5) await new Promise(setImmediate);
	waiting[4]('{"none":true}');
	assert.equal((await next).status, 200);
});

test('only a real page under the learner\'s own goals id is read', async () => {
	const { asked, post } = open(async () => '{"none":true}');
	for (const [body, to] of [[{ page }, 'learner-goals:chat-1'], [{}, id], [{ page: { ...page, text: ' ' } }, id], [{ page: { ...page, text: 'x'.repeat(60_001) } }, id], [{ page, tutor: 'z' }, id]]) {
		assert.equal((await post(body, to)).status, 400);
	}
	assert.equal(asked.length, 0);
});

test('one learner cannot have page after page read without end', async () => {
	const { asked, post } = open(async () => '{"none":true}');
	const statuses = [];
	for (let sent = 0; sent < 17; sent += 1) statuses.push((await post({ page })).status);
	assert.deepEqual([statuses.at(14), statuses.at(15), asked.length], [200, 429, 15]);
	assert.equal((await post({ page }, goalsConversation('another-learner'))).status, 200);
});

test('the sixty shared reads are the last hour’s, so none are doubled across the turn of an hour', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 0 });
	const { post } = open(async () => '{"none":true}');
	let guest = 0;
	const read = async (times) => {
		let ok = 0;
		for (let sent = 0; sent < times; sent += 1) ok += (await post({ page }, goalsConversation(`guest-${guest += 1}`))).status === 200 ? 1 : 0;
		return ok;
	};
	const minute = 60_000;
	assert.equal(await read(1), 1);
	t.mock.timers.tick(59 * minute);
	assert.equal(await read(61), 59);
	t.mock.timers.tick(minute);
	assert.equal(await read(60), 1);
	t.mock.timers.tick(59 * minute);
	assert.equal(await read(61), 59);
});

test('learners share sixty reads an hour, so new guests cannot keep the model reading', async () => {
	const { asked, post } = open(async () => '{"none":true}');
	const statuses = [];
	for (let guest = 0; guest < 62; guest += 1) statuses.push((await post({ page }, goalsConversation(`guest-${guest}`))).status);
	assert.deepEqual([statuses.at(59), statuses.at(60), statuses.at(61), asked.length], [200, 429, 429, 60]);
});
