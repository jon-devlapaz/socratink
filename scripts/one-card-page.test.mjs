import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { startStaticServer } from './static-test-server.mjs';

// The one-card page (card.html). Failure cases: a half-written answer is lost on leaving, or comes back on another card; the
// page says "saved" when the server did not read the card back; a broken connection drops words or sends them twice; a reply
// that failed takes the learner's words with it; words go to a card that another tab already finished.
const [first, second] = ['What must it check first?', 'What is the simplest list?'];
const at = '2026-12-26T03:00:00.000Z';
const card = (number, question, more = {}) => ({ id: `learner:one-card-${number}`, at, question, state: 'open', turns: [], ...more });
const answered = (words) => ({ state: 'finished', turns: [{ kind: 'answer', words, reply: 'That holds.' }] });

let server;
let browser;
before(async () => { server = await startStaticServer(); browser = await chromium.launch({ headless: true }); });
after(async () => { try { await browser?.close(); } finally { await server?.close(); } });

/** The page over a scripted server. `api` is the server's side: change it between steps. */
async function desk(t, cards) {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	t.after(() => context.close());
	const api = { cards, sent: [], down: false, onSend: undefined };
	await context.route('**/api/**', async (route) => {
		const { pathname } = new URL(route.request().url());
		const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
		if (pathname.endsWith('/session')) return json({ userId: 'learner', aliases: [], kind: 'guest' });
		if (api.down) return route.abort();
		if (pathname.endsWith('/one-card')) return json({ cards: api.cards });
		if (route.request().method() !== 'POST') return route.abort();
		api.sent.push(route.request().postDataJSON());
		const refused = await api.onSend?.();
		return refused === 'lost' ? route.abort() : refused ? json(refused, 403) : json({ submissionId: '1' }, 202);
	});
	const open = async (hash = '') => {
		const page = await context.newPage();
		page.setDefaultTimeout(5_000);
		await page.goto(`${server.origin}/card.html${hash}`);
		await page.locator('.one-card, .one-card-stack').waitFor();
		return page;
	};
	return { api, open };
}
const field = (page) => page.locator('#one-card-words');
const press = (page, name) => page.getByRole('button', { name }).click();

test('a half-written answer is there after leaving, and never on another card or question', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('It checks whether');
	await page.getByText('Kept on this device').waitFor();
	await page.close();
	const back = await open();
	assert.equal(await field(back).inputValue(), 'It checks whether');
	api.cards = [card(1, second)];
	assert.equal(await field(await open()).inputValue(), '', 'the same card under another question');
	api.cards = [card(1, first, answered('Zero.')), card(2, second)];
	assert.equal(await field(await open()).inputValue(), '', 'the next card');
	const read = await open('#card-1');
	await read.getByText('Not sent').waitFor();
	assert.ok(await read.getByText('It checks whether').isVisible(), 'words that were never sent are still shown');
});

test('a sent answer names the question it answers, leaves no draft, and is saved only once read back', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	assert.ok(await page.getByRole('button', { name: 'Send' }).isDisabled());
	const words = 'Whether n is zero.\n\n  Then it stops.';
	api.onSend = () => { api.cards = [card(1, first, answered(words))]; };
	await field(page).fill(words);
	await press(page, 'Send');
	await page.getByRole('button', { name: 'Keep card' }).waitFor();
	assert.deepEqual(api.sent, [{ kind: 'user', body: words, shown: first }]);
	assert.equal(await page.locator('.one-card-words').textContent(), words);
	assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('card-draft')).length), 0);
	assert.equal(await page.getByText(/saved/).count(), 0);
	api.down = true;
	await press(page, 'Keep card');
	await page.getByText('can’t check that this card is saved').waitFor();
	assert.equal(await page.getByText('is saved.', { exact: false }).filter({ hasText: 'Card 01' }).count(), 0);
	api.down = false;
	await press(page, 'Keep card');
	await page.getByText('Card 01 is saved.').waitFor();
	await page.locator('.one-card-stack a').click();
	assert.equal(await page.locator('.one-card-words').textContent(), words, 'it opens again with the same words');
});

test('a lost connection keeps the words, and does not send them twice', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('Whether n is zero.');
	api.down = true;
	await press(page, 'Send');
	await page.getByText('Your words are still here').waitFor();
	assert.equal(await field(page).inputValue(), 'Whether n is zero.');
	assert.equal(api.sent.length, 0);
	api.down = false;
	api.onSend = () => 'lost';
	await press(page, 'Send');
	await page.getByText('did not go through').waitFor();
	assert.equal(await field(page).inputValue(), 'Whether n is zero.');
	// This time the words arrive and only the receipt is lost.
	api.onSend = () => { api.cards = [card(1, first, answered('Whether n is zero.'))]; return 'lost'; };
	await press(page, 'Send');
	await page.getByRole('button', { name: 'Keep card' }).waitFor();
	assert.equal(await page.getByText('Not sent').count(), 0);
});

test('a reply that failed gives the words back', async (t) => {
	const { open } = await desk(t, [card(1, first, { unsent: 'Whether n is zero.' })]);
	assert.equal(await field(await open()).inputValue(), 'Whether n is zero.');
});

test('a card finished in another tab takes no more words, and says so', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('My second try.');
	api.cards = [card(1, first, answered('Zero.'))];
	await press(page, 'Send');
	await page.getByText('moved on in another tab').waitFor();
	assert.equal(api.sent.length, 0);
	assert.ok(await page.getByText('My second try.').isVisible());
});

test('a guest out of turns is asked to sign in, and keeps the words', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('Whether n is zero.');
	api.onSend = () => ({ error: { type: 'guest_turn_limit', message: 'Sign in to continue this conversation.' } });
	await press(page, 'Send');
	await page.getByRole('link', { name: 'Sign in' }).waitFor();
	assert.equal(await field(page).inputValue(), 'Whether n is zero.');
});

test('help is named beside the answer that had it, and on the card in the stack', async (t) => {
	const { open } = await desk(t, [card(1, first, { state: 'finished', turns: [{ kind: 'help', words: 'Can I get a hint?', reply: 'Look at n.' },
		{ kind: 'answer', words: 'Whether n is zero.', withHelp: true, reply: 'You wrote "Whether n is zero", and that holds.' }] })]);
	const page = await open();
	await page.locator('.one-card-stack').getByText('With help').waitFor();
	await page.locator('.one-card-stack a').click();
	await page.locator('.one-card').waitFor();
	const [asked, tried] = await page.locator('.one-card-turn').all();
	assert.equal(await asked.getByText('Help from Socratink').count(), 1);
	assert.equal(await asked.getByText('With help').count(), 0);
	assert.equal(await tried.getByText('With help').count(), 1);
	assert.equal(await tried.locator('.ink-mark').textContent(), 'Whether n is zero', 'the pencil line is under the words the reply quotes');
});
