import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp } from './home-browser.mjs';

// The page line a shown goal rests on goes with that goal, in a real browser. Failure cases: the line never leaves the
// browser; words the learner changed take the line of the goal they came from; a goal takes another goal's line.
const offered = ['Explain which way water moves', 'Know why a cell swells', 'Decide when salt water harms a cell'];
const lines = ['Osmosis moves water toward the saltier side.', 'A cell swells when water crosses into it.', ''];
const chapter = { name: 'Chapter 5.txt', mimeType: 'text/plain', buffer: Buffer.from(lines.join(' ')) };

/** Lays the page in, goes on to goal `at`, sends it or `edit(goal)`, and gives the message that left. */
async function sent(t, { reply = { goals: offered, lines }, at = 0, edit } = {}) {
	const { page, posts } = await openApp(t, { fresh: true, goals: () => ({ json: reply }) });
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.locator('.tray input[type=file]').setInputFiles(chapter);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	for (let turn = 1; turn <= at; turn += 1) {
		await page.getByRole('button', { name: 'Another goal' }).click();
		await expect(field).toHaveAttribute('placeholder', offered[turn]);
	}
	const words = edit ? edit(offered[at]) : offered[at];
	if (edit) await field.fill(words);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('.turn.you')).toContainText(words);
	assert.equal(posts.length, 1);
	const [{ body }] = posts;
	assert.deepEqual([body.body, body.page.name], [words, 'Chapter 5.txt']);
	assert.deepEqual(Object.keys(body.page).sort(), ['id', 'name', 'text']);
	return body;
}

test('Send on a shown goal carries its line, an edited goal carries none, a stub with no lines carries none', async (t) => {
	await t.test('the goal showing', async (t) => assert.equal((await sent(t)).goalLine, lines[0]));
	await t.test('the next goal', async (t) => assert.equal((await sent(t, { at: 1 })).goalLine, lines[1]));
	await t.test('a goal whose line was too long to send', async (t) => assert.equal('goalLine' in await sent(t, { at: 2 }), false));
	await t.test('an edited goal', async (t) => assert.equal('goalLine' in await sent(t, { edit: (goal) => `${goal} and why` }), false));
	await t.test('a server that gives no lines', async (t) => assert.equal('goalLine' in await sent(t, { reply: { goals: offered } }), false));
	await t.test('the longest line the server takes', async (t) => assert.equal((await sent(t, { reply: { goals: offered, lines: ['x'.repeat(600), lines[1], ''] } })).goalLine, 'x'.repeat(600)));
	await t.test('a line the server would refuse', async (t) => assert.equal('goalLine' in await sent(t, { reply: { goals: offered, lines: ['x'.repeat(601), lines[1], ''] } }), false));
	await t.test('a line that is not words', async (t) => assert.equal('goalLine' in await sent(t, { reply: { goals: offered, lines: [7, lines[1], ''] } }), false));
	await t.test('lines that do not pair with the goals', async (t) => assert.equal('goalLine' in await sent(t, { reply: { goals: offered, lines: [lines[0]] } }), false));
});
