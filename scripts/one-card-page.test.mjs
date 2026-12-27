import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { startStaticServer } from './static-test-server.mjs';

// The one-card page (card.html). Failure cases: a half-written answer is lost on leaving, or comes back on another card; the
// page says "saved" when the server did not read the card back; a broken connection drops words or sends them twice; a reply
// that failed takes the learner's words with it; words go to a card that another tab already finished.
const [first, second] = ['What must it check first?', 'What is the simplest list?'];
const at = '2026-12-26T03:00:00.000Z';
const card = (number, question, more = {}) => ({ id: `learner:one-card-${number}`, at, question, state: 'open', turns: [], last: '', ...more });
const answered = (words) => ({ state: 'finished', last: '1', turns: [{ kind: 'answer', words, reply: 'That holds.' }] });

let server;
let browser;
before(async () => { server = await startStaticServer(); browser = await chromium.launch({ headless: true }); });
after(async () => { try { await browser?.close(); } finally { await server?.close(); } });

/** The page over a scripted server. `api` is the server's side: change it between steps. */
async function desk(t, cards) {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	t.after(() => context.close());
	const api = { cards, sent: [], down: false, unknown: false, slow: undefined, nextId: '1', learner: 'learner', onSend: undefined, hold: undefined };
	await context.route('**/api/**', async (route) => {
		const { pathname } = new URL(route.request().url());
		const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
		if (pathname.endsWith('/session') && api.slow) await api.slow;
		if (pathname.endsWith('/session') && api.unknown) return route.abort();
		if (pathname.endsWith('/session')) return json({ userId: api.learner, aliases: [], kind: 'guest' });
		if (api.down) return route.abort();
		if (pathname.endsWith('/one-card') && api.hold && pathname.includes(api.learner)) {
			const body = { cards: api.cards };
			await api.hold();
			return json(body);
		}
		if (pathname.endsWith('/one-card')) return pathname.includes(api.learner) ? json({ cards: api.cards }) : json({ error: { type: 'forbidden', message: 'No.' } }, 403);
		if (route.request().method() !== 'POST') return route.abort();
		api.sent.push(route.request().postDataJSON());
		const refused = await api.onSend?.();
		return refused === 'lost' ? route.abort() : refused ? json(refused, { moved_on: 409, gateway: 504 }[refused.error.type] ?? 403) : json({ submissionId: api.nextId }, 202);
	});
	const open = async (hash = '') => {
		const page = await context.newPage();
		page.setDefaultTimeout(5_000);
		await page.goto(`${server.origin}/card.html${hash}`);
		await page.locator('.one-card, .one-card-stack').waitFor();
		return page;
	};
	return { api, context, open };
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
	assert.deepEqual(api.sent, [{ kind: 'user', body: words, after: '', shown: first }]);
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
	await press(page, 'Look again');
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
	const { open } = await desk(t, [card(1, first, { last: '1', failed: true, unsent: 'Whether n is zero.' })]);
	assert.equal(await field(await open()).inputValue(), 'Whether n is zero.');
});

test('a card finished in another tab takes no more words, and says so', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('My second try.');
	api.onSend = () => { api.cards = [card(1, first, answered('Zero.'))]; return { error: { type: 'moved_on', message: 'Moved on.' } }; };
	await press(page, 'Send');
	await page.getByText('moved on in another tab').waitFor();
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

test('a lost send is not taken for received because another tab answered', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('I check for zero.');
	api.onSend = () => { api.cards = [card(1, first, answered('Another tab won.'))]; return 'lost'; };
	await press(page, 'Send');
	await page.getByText('Not sent').waitFor();
	assert.ok(await page.getByText('I check for zero.').isVisible());
	await page.reload();
	assert.ok(await (await open('#card-1')).getByText('I check for zero.').isVisible(), 'still there after a reload');
});

test('an answer stored behind a server error is not offered for sending again', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('Whether n is zero.');
	api.onSend = () => { api.cards = [card(1, first, answered('Whether n is zero.'))]; return { error: { type: 'gateway', message: 'Timed out.' } }; };
	await press(page, 'Send');
	await page.getByRole('button', { name: 'Keep card' }).waitFor({ timeout: 5000 });
	assert.equal(await page.getByText('Not sent').count(), 0);
});

test('an answer the server has is not shown again as not sent, when the page closed before the receipt', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('Whether n is zero.');
	await page.close();
	api.cards = [card(1, first, answered('Whether n is zero.'))];
	const back = await open('#card-1');
	assert.equal(await back.getByText('Whether n is zero.').count(), 1);
	assert.equal(await back.getByText('Not sent').count(), 0);
});

test('two tabs share one draft, so neither writes over words it does not show', async (t) => {
	const { open } = await desk(t, [card(1, first)]);
	const [one, two] = [await open(), await open()];
	await field(one).fill('First tab');
	await two.waitForFunction(() => document.querySelector('#one-card-words').value === 'First tab');
	await field(two).press('End');
	await field(two).pressSequentially(' and second');
	await one.waitForFunction(() => document.querySelector('#one-card-words').value === 'First tab and second');
	// A change this tab never heard of, as after sleep: both are kept.
	await one.evaluate(() => { const key = Object.keys(localStorage).find((each) => each.includes('card-draft'));
		localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), words: 'Written while asleep' })); });
	await field(one).fill('Mine');
	await one.reload();
	assert.equal(await field(one).inputValue(), 'Mine\n\nWritten while asleep');
});

test('erased words stay erased', async (t) => {
	const { open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('I erased this');
	await field(page).fill('');
	await page.reload();
	assert.equal(await field(page).inputValue(), '');
});

test('nothing of one learner stays on the screen after another signs in', async (t) => {
	const { api, open } = await desk(t, [card(1, first, answered('My private answer.')), card(2, second)]);
	const page = await open();
	await field(page).fill('My private draft.');
	api.learner = 'someone-else';
	api.cards = [{ ...card(1, first), id: 'someone-else:one-card-1' }];
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.getByText('Card 01').waitFor();
	assert.equal(await field(page).inputValue(), '');
	assert.equal(await page.getByRole('link', { name: /My cards/ }).count(), 0);
	assert.ok(!(await page.locator('body').textContent()).includes('private'));
});

test('a slow answer to one learner never shows after another signs in', async (t) => {
	const { api, open } = await desk(t, [card(1, first, answered('My private answer.')), card(2, second)]);
	const page = await open();
	const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
	let arrive;
	const late = page.waitForResponse((response) => response.url().endsWith('learner%3Aone-card/one-card') && response.status() === 200);
	const asked = new Promise((resolve) => { api.hold = () => { resolve(); return new Promise((done) => { arrive = done; }); }; });
	await focus();
	await asked;
	api.hold = undefined;
	api.learner = 'someone-else';
	api.cards = [{ ...card(1, first), id: 'someone-else:one-card-1' }];
	await focus();
	await page.getByText('Card 01').waitFor();
	assert.equal(await page.getByRole('link', { name: /My cards/ }).count(), 0);
	arrive();
	await (await late).finished();
	await page.waitForTimeout(200);
	assert.equal(await page.getByText('Card 02').count(), 0);
	assert.equal(await page.getByRole('link', { name: /My cards/ }).count(), 0, 'the earlier learner’s cards stay away');
});

test('a page still loading for one learner starts again for the next', async (t) => {
	const { api, context, open } = await desk(t, [card(1, first, answered('My private answer.')), card(2, second)]);
	let arrive;
	const asked = new Promise((resolve) => { api.hold = () => { resolve(); return new Promise((done) => { arrive = done; }); }; });
	const opening = open();
	await asked;
	api.hold = undefined;
	api.learner = 'someone-else';
	api.cards = [{ ...card(1, first), id: 'someone-else:one-card-1' }];
	const [tab] = context.pages();
	await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
	await opening;
	arrive();
	await tab.waitForTimeout(300);
	assert.equal(await tab.getByText('Card 02').count(), 0);
	assert.equal(await tab.getByRole('link', { name: /My cards/ }).count(), 0);
});

test('words on their way are gone from the screen once another learner is signed in', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('My private words.');
	let arrive;
	api.onSend = () => new Promise((resolve) => { arrive = resolve; });
	await press(page, 'Send');
	await page.getByText('Sending').waitFor();
	api.learner = 'someone-else';
	api.cards = [{ ...card(1, first), id: 'someone-else:one-card-1' }];
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.getByText('My private words.').waitFor({ state: 'detached' });
	arrive({ error: { type: 'forbidden', message: 'No.' } });
	await page.waitForTimeout(200);
	assert.ok(!(await page.locator('body').textContent()).includes('private'));
	assert.equal(await field(page).inputValue(), '');
});

test('nothing of the learner shows while the page cannot tell who is signed in, and it all comes back', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('My private words.');
	let arrive;
	api.onSend = () => new Promise((resolve) => { arrive = resolve; });
	await press(page, 'Send');
	await page.getByText('Sending').waitFor();
	api.unknown = api.down = true;
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.getByText('can’t tell who is signed in').waitFor();
	assert.equal(await page.getByText('My private words.').isVisible(), false);
	arrive('lost');
	await page.waitForTimeout(200);
	assert.equal(await field(page).isVisible(), false);
	api.unknown = api.down = false;
	await press(page, 'Look again');
	await field(page).waitFor();
	assert.equal(await field(page).inputValue(), 'My private words.');
	api.unknown = true;
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.getByText('can’t tell who is signed in').waitFor();
	api.unknown = false;
	api.learner = 'someone-else';
	api.cards = [{ ...card(1, first), id: 'someone-else:one-card-1' }];
	await press(page, 'Look again');
	await field(page).waitFor();
	assert.equal(await field(page).inputValue(), '');
});

test('coming back again and again does not put off hiding the card', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const page = await open();
	await field(page).fill('My private words.');
	api.slow = new Promise(() => {});
	api.down = true;
	for (let times = 0; times < 4; times++) {
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		await page.waitForTimeout(400);
	}
	assert.equal(await field(page).isVisible(), false);
});

/** Two tabs on one card. The first sends `words` as message `id` and its reply fails; the second erases them before it hears. */
async function erasedUnheard({ api, open }, id, words) {
	const [one, two] = [await open(), await open()];
	await field(one).fill(words);
	await two.waitForFunction((text) => document.querySelector('#one-card-words')?.value === text, words);
	api.nextId = id;
	api.onSend = () => { api.cards = [card(1, first, { last: id, failed: true, unsent: words })]; };
	await press(one, 'Send');
	await one.getByText('Sending').waitFor({ state: 'detached' });
	await field(two).fill('');
	return two;
}

test('words erased from a second failed try stay erased, though the tab knows only the first', async (t) => {
	const desked = await desk(t, [card(1, first, { last: 'old', failed: true, unsent: 'An earlier try.' })]);
	const two = await erasedUnheard(desked, 'new', 'I take this back.');
	await two.reload();
	assert.equal(await field(two).inputValue(), '');
});

test('words erased while they are on their way stay erased, though the receipt comes after', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const [one, two] = [await open(), await open()];
	await field(one).fill('Retry this.');
	await two.waitForFunction(() => document.querySelector('#one-card-words')?.value === 'Retry this.');
	let arrive;
	api.onSend = () => new Promise((resolve) => { arrive = resolve; });
	await press(one, 'Send');
	await one.getByText('Sending').waitFor();
	await field(two).fill('');
	api.cards = [card(1, first, { last: '1', failed: true, unsent: 'Retry this.' })];
	arrive();
	await one.getByText('Sending').waitFor({ state: 'detached' });
	for (const page of [two, one]) {
		await page.reload();
		assert.equal(await field(page).inputValue(), '');
	}
});

test('an answer refused in one tab stays, though another tab sent and erased other words', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const [one, two] = [await open(), await open()];
	await field(one).fill('I check for zero.');
	await two.waitForFunction(() => document.querySelector('#one-card-words')?.value === 'I check for zero.');
	let refuse;
	api.onSend = () => new Promise((resolve) => { refuse = () => resolve({ error: { type: 'moved_on', message: 'Moved on.' } }); });
	await press(one, 'Send');
	await one.getByText('Sending').waitFor();
	await field(two).fill('Another try.');
	api.onSend = () => { api.cards = [card(1, first, { last: '1', failed: true, unsent: 'Another try.' })]; };
	await press(two, 'Send');
	await two.waitForFunction(() => JSON.parse(Object.entries(localStorage).find(([key]) => key.includes('card-draft'))[1]).sent?.id === '1');
	await two.getByText('Sending').waitFor({ state: 'detached' });
	await field(two).fill('');
	refuse();
	await one.getByText('Sending').waitFor({ state: 'detached' });
	assert.equal(await field(one).inputValue(), 'I check for zero.');
	await one.reload();
	assert.equal(await field(one).inputValue(), 'I check for zero.');
});

test('an answer refused in one tab stays, though another tab sent and erased the same words', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const [one, two] = [await open(), await open()];
	await field(one).fill('I check for zero.');
	await two.waitForFunction(() => document.querySelector('#one-card-words')?.value === 'I check for zero.');
	let refuse;
	api.onSend = () => new Promise((resolve) => { refuse = () => resolve({ error: { type: 'moved_on', message: 'Moved on.' } }); });
	await press(one, 'Send');
	await one.getByText('Sending').waitFor();
	await field(two).fill('I check for zero.');
	api.onSend = () => { api.cards = [card(1, first, { last: '1', failed: true, unsent: 'I check for zero.' })]; };
	await press(two, 'Send');
	await two.waitForFunction(() => JSON.parse(Object.entries(localStorage).find(([key]) => key.includes('card-draft'))[1]).sent?.id === '1');
	await two.getByText('Sending').waitFor({ state: 'detached' });
	await field(two).fill('');
	refuse();
	await one.getByText('Sending').waitFor({ state: 'detached' });
	assert.equal(await field(one).inputValue(), 'I check for zero.');
	await one.reload();
	assert.equal(await field(one).inputValue(), 'I check for zero.');
});

test('an erasure holds though an earlier turn has the same words', async (t) => {
	const words = 'Can I have a hint?';
	const helped = { turns: [{ kind: 'help', words, reply: 'Think of zero.' }], last: '0' };
	const { api, open } = await desk(t, [card(1, first, helped)]);
	const page = await open();
	await field(page).fill(words);
	api.onSend = () => { api.cards = [card(1, first, { ...helped, last: '1', failed: true, unsent: words })]; };
	await press(page, 'Send');
	await page.getByText('Sending').waitFor({ state: 'detached' });
	await field(page).fill('');
	await page.reload();
	assert.equal(await field(page).inputValue(), '');
});

test('an erasure keeps to its own message, though this browser never read that message', async (t) => {
	const desked = await desk(t, [card(1, first)]);
	const two = await erasedUnheard(desked, '1', 'I take this back.');
	desked.api.cards = [card(1, first, { last: '2', failed: true, unsent: 'I take this back.' })];
	await two.reload();
	assert.equal(await field(two).inputValue(), 'I take this back.');
});

test('words erased in a tab that has not heard the reply failed stay erased', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const [one, two] = [await open(), await open()];
	await field(one).fill('I take this back.');
	await two.waitForFunction(() => document.querySelector('#one-card-words')?.value === 'I take this back.');
	api.onSend = () => { api.cards = [card(1, first, { last: '1', failed: true, unsent: 'I take this back.' })]; };
	await press(one, 'Send');
	await one.getByText('Sending').waitFor({ state: 'detached' });
	await field(two).fill('');
	for (const page of [two, one]) {
		await page.reload();
		assert.equal(await field(page).inputValue(), '');
	}
	api.cards = [card(1, first, { last: '2', failed: true, unsent: 'A later try.' })];
	assert.equal(await field(await open()).inputValue(), 'A later try.');
	api.cards = [card(1, first, { last: '3', failed: true, unsent: 'I take this back.' })];
	assert.equal(await field(await open()).inputValue(), 'I take this back.', 'the same words, sent again elsewhere, are a new try');
});

test('words erased after a failed reply stay erased, and a later failure still gives its words back', async (t) => {
	const { api, open } = await desk(t, [card(1, first, { last: '1', failed: true, unsent: 'I take this back.' })]);
	const page = await open();
	assert.equal(await field(page).inputValue(), 'I take this back.');
	await field(page).fill('');
	await page.reload();
	assert.equal(await field(page).inputValue(), '');
	assert.equal(await field(await open()).inputValue(), '', 'and in another tab');
	api.cards = [card(1, first, { last: '2', failed: true, unsent: 'A later try.' })];
	assert.equal(await field(await open()).inputValue(), 'A later try.');
});

test('words on their way come back when they are refused, though another tab wrote and sent meanwhile', async (t) => {
	const { api, open } = await desk(t, [card(1, first)]);
	const [one, two] = [await open(), await open()];
	await field(one).fill('I check for zero.');
	let arrive;
	const held = new Promise((resolve) => { arrive = resolve; });
	api.onSend = async () => { api.onSend = () => { api.cards = [card(1, first, answered('Another tab won.'))]; }; await held; return { error: { type: 'moved_on', message: 'Moved on.' } }; };
	await press(one, 'Send');
	await field(two).fill('Another tab won.');
	await press(two, 'Send');
	await two.getByRole('button', { name: 'Keep card' }).waitFor();
	arrive();
	await one.getByText('Not sent').waitFor();
	assert.ok(await one.getByText('I check for zero.').isVisible());
	assert.ok(await (await open('#card-1')).getByText('I check for zero.').isVisible(), 'and after a reload');
});
