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
	assert.deepEqual(await response.json(), { goals: ['Explain which way water moves', 'Explain why a cell swells'] });
	assert.deepEqual(asked, [{ conversation: id, tutor: 'b' }]);
	assert.ok(prompts[0].includes(text));
});

test('a page with no ideas in it, and a failed, garbled or slow reply, offer no goals', async () => {
	for (const complete of [async () => '{"none":true}', async () => { throw new Error('down'); }, async () => 'no json\nnull', () => new Promise(() => {})]) {
		const response = await open(complete, { readWithinMs: 30 }).post({ page });
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { goals: [] });
	}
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
