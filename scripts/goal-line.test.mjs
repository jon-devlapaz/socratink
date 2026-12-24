import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { goalsConversation } from '../src/config/chat-wire.ts';
import * as pageGoals from '../src/learning/page-goals.ts';
import { mountGoalsRoute } from '../src/server/goals-route.ts';

// Failure cases: a line that is not on the page is handed back; a goal gets another goal's line once a repeat is dropped or
// the list is cut; a line too long to keep takes its goal away with it.
const id = goalsConversation('learner-lines');

async function read(text, entries) {
	const app = new Hono();
	mountGoalsRoute(app, { modelFor: async () => ({ complete: async () => entries.map(([goal, quote]) => JSON.stringify({ goal, quote })).join('\n') }) });
	const page = { id: '00000000-0000-4000-8000-000000000001', name: 'Chapter 5.pdf', text };
	const response = await app.request(`/${encodeURIComponent(id)}/goals`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page }) });
	assert.equal(response.status, 200);
	return response.json();
}

test('lineOnPage gives the line as the check read it, or nothing', () => {
	const { lineOnPage } = pageGoals;
	const text = 'Osmosis moves water\nacross a membrane. Cells swell because it’s less salty. Exactly 19 chars it.';
	assert.equal(lineOnPage(text, 'Osmosis moves water\n  across a membrane.'), 'Osmosis moves water across a membrane.');
	assert.equal(lineOnPage(text, 'Cells swell because it\'s less salty.'), 'Cells swell because it\'s less salty.');
	const short = 'Exactly 19 chars it';
	assert.equal(short.length, 19);
	assert.equal(lineOnPage(text, short), undefined);
	assert.equal(lineOnPage(text, `${short}.`), `${short}.`);
	assert.equal(lineOnPage(text, 'Salt draws the water out of a slug.'), undefined);
});

test('lines stay beside their goals after the repeat and the cut', async () => {
	const quotes = ['one', 'two', 'three', 'four', 'five', 'six'].map((each) => `The page teaches idea number ${each} here.`);
	const { goals, lines } = await read(quotes.join('\n'), [
		['Explain idea one', quotes[0]],
		['Explain idea two', quotes[1]],
		['Explain idea one', quotes[2]],
		['Explain idea four', quotes[3]],
		['Explain idea five', quotes[4]],
		['Explain idea six', quotes[5]],
	]);
	assert.deepEqual(goals, ['Explain idea one', 'Explain idea two', 'Explain idea four', 'Explain idea five']);
	assert.deepEqual(lines, [quotes[0], quotes[1], quotes[3], quotes[4]]);
});

test('a line over the cap leaves its goal offered with no line', async () => {
	const atCap = 'a'.repeat(600);
	const over = 'b'.repeat(700);
	assert.deepEqual(await read(`${over}\n${atCap}`, [['Explain the long line', over]]), { goals: ['Explain the long line'], lines: [''] });
	assert.deepEqual(await read(`${over}\n${atCap}`, [['Explain the capped line', atCap]]), { goals: ['Explain the capped line'], lines: [atCap] });
});

test('a repeated goal whose first line is not on the page keeps the one that is, in the form the check read', async () => {
	const text = 'Water crosses the membrane\ntoward the saltier side. Salt cannot cross it at all.';
	assert.deepEqual(await read(text, [
		['Explain osmosis', 'This sentence is nowhere on the page at all.'],
		['Explain osmosis', 'Water crosses the membrane\n  toward the saltier side.'],
	]), { goals: ['Explain osmosis'], lines: ['Water crosses the membrane toward the saltier side.'] });
});

test('a line one over the cap is dropped, and the lines after it stay with their goals', async () => {
	const over = 'c'.repeat(601);
	const kept = 'Salt cannot cross the membrane at all.';
	assert.deepEqual(await read(`${over}\n${kept}`, [['Explain the long line', over], ['Explain the salt', kept]]),
		{ goals: ['Explain the long line', 'Explain the salt'], lines: ['', kept] });
});

test('a blank goal is not offered, and a goal is offered without the spaces around it', async () => {
	const line = 'Salt cannot cross the membrane at all.';
	assert.deepEqual(await read(line, [['   ', line], ['', line], ['  Explain the salt  ', line], ['Explain the salt', line]]), { goals: ['Explain the salt'], lines: [line] });
});

test('a goal of exactly 80 characters is offered, and one of 81 is not', async () => {
	const line = 'Salt cannot cross the membrane at all.';
	assert.deepEqual(await read(line, [['a'.repeat(80), line], ['b'.repeat(81), line]]), { goals: ['a'.repeat(80)], lines: [line] });
});
