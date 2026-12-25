import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maxPageLength } from '../src/config/chat-message.ts';
import { describeFile } from '../src/ui/client/tray.ts';
import { expect, libraryHeading, openApp, userId } from './home-browser.mjs';
import { pdfOf } from './pdf-fixture.mjs';

// The tray at the foot of Home (tray.tsx, tray.css), in a real browser with the server's routes scripted. Failure cases:
// a page sent before the learner presses Send, or a message sent without the page beside it; a file the tutor can't read taken as if it could; a file or words lost on the way through another screen; a page
// typed into the tray thrown away; two trays at the foot of Home; a drop that opens the file over Socratink; the tray
// left standing over a conversation; a page that scrolls sideways.

const begin = (page) => page.getByRole('heading', { name: 'What would you like to understand?' });
/** The lip at the foot of Begin; the + in the writing field has the same name and opens the same tray. */
const lip = (page) => page.locator('.tray-lip').getByRole('button');
const add = (page) => page.locator('.tray-lip').getByRole('button', { name: 'Add pages' });
/** The tab of the folder that a page in the tray makes of the writing field. */
const folder = (page) => page.locator('.tray-tab');
/** Takes the page out through its folder, and shuts the tray. */
async function takeOut(page) {
	await folder(page).click();
	await page.getByRole('button', { name: 'Take it out' }).click();
	await page.getByRole('button', { name: 'Done' }).click();
}
const chapter = { name: 'Chapter 5.pdf', mimeType: 'application/pdf', buffer: pdfOf(['Osmosis moves water.', 'It crosses a membrane.']) };
const send = (page) => page.getByRole('button', { name: 'Send message', exact: true });

const conversationIn = (page) => page.evaluate(() => Object.values(localStorage).find((value) => value.startsWith('discovery-test:')));

/** The server's history of a chat: one message, sent with this page, and its reply. */
const answered = (page, id, sent) => page.route('**/api/agents/chat/**', (route) => decodeURIComponent(route.request().url()).endsWith(id) && route.request().method() === 'GET'
	? route.fulfill({ json: { v: 1, conversationId: id, settlements: [{ submissionId: '1', outcome: 'completed' }], messages: [
		{ id: '1:user', role: 'user', display: 'visible', submissionId: '1', metadata: { page: sent }, parts: [{ type: 'text', text: 'Why 42?', state: 'done' }] },
		{ id: '1:assistant', role: 'assistant', display: 'visible', submissionId: '1', parts: [{ type: 'text', text: 'What returns it?', state: 'done' }] }] } }) : route.fallback());

const kept = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('socratink-tray') || '{}'));

async function drag(page, type, name = 'notes.txt', text = 'Osmosis') {
	await page.evaluate(([type, name, text]) => {
		const data = new DataTransfer();
		data.items.add(new File([text], name, { type: 'text/plain' }));
		const event = new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true });
		document.body.dispatchEvent(event);
		window.lastDragStopped = event.defaultPrevented;
	}, [type, name, text]);
	return page.evaluate(() => window.lastDragStopped);
}

test('a file goes in the tray, shows in the writing field, stays through another screen and comes out, and no message is sent', async (t) => {
	const { page, posts, asked } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const before = asked.length;
	await page.locator('.tray-open').click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await expect(tray).toBeVisible();
	await expect(tray).toHaveAccessibleDescription('Your page’s words go to Socratink’s AI tutor, to suggest what to ask. They join the chat when you send.');
	const choosing = page.waitForEvent('filechooser');
	await tray.getByRole('button', { name: 'Choose a file' }).click();
	await (await choosing).setFiles(chapter);
	await expect(tray).toBeHidden();
	await expect(page.locator('#message')).toBeFocused();
	await expect(page.locator('#message')).toHaveAttribute('placeholder', 'What doesn’t make sense yet?');
	await expect(folder(page)).toHaveText('Chapter 5');
	// The lip stays, without its words: the folder has the name.
	await expect(lip(page)).toHaveAccessibleName('Your pages');
	await expect(lip(page).locator('span')).toHaveCSS('opacity', '0');
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(lip(page)).toBeHidden();
	await page.goBack();
	await page.getByRole('button', { name: 'Open Chapter 5.pdf' }).click();
	await expect(tray.getByText('PDF, 1 KB')).toBeVisible();
	await expect(tray.locator('.tray-sheet')).toContainText('Osmosis moves water.');
	await expect(tray.getByText('Opening a library topic takes the file out.')).toBeVisible();
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await expect(tray.getByRole('button', { name: 'Choose a file' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(add(page)).toBeVisible();
	assert.equal(posts.length, 0);
	assert.deepEqual(asked.slice(before).filter((each) => !each.startsWith('GET')), [`POST /api/agents/chat/${encodeURIComponent(`${userId}:goals`)}/goals`]);
});

test('the page goes with the first message, its name shows in the chat, and the tray is empty after', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.locator('.tray input[type=file]').setInputFiles(chapter);
	await page.getByRole('button', { name: 'Open Chapter 5.pdf' }).waitFor();
	await expect(send(page)).toBeDisabled();
	await page.locator('#message').fill('Why does the cell swell?');
	await send(page).click();
	await expect(page.locator('.turn.you')).toContainText('Chapter 5.pdf');
	await expect(page.locator('.turn.you')).toContainText('Why does the cell swell?');
	assert.deepEqual(posts.map(({ body }) => [body.body, body.page]), [['Why does the cell swell?',
		{ id: posts[0].body.page.id, name: 'Chapter 5.pdf', text: 'Osmosis moves water.\n\nIt crosses a membrane.' }]]);
	await expect(page.locator('.tray-open')).toHaveAttribute('aria-label', 'Add pages');
});

test('a message the server refused keeps its page, and Send again sends both', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	let refuse = true;
	await page.route('**/api/agents/**', (route) => route.request().method() === 'POST' && refuse
		? route.fulfill({ status: 503, json: { error: { type: 'due_lookup_failed', message: 'Please try again.' } } }) : route.fallback());
	await page.locator('.tray input[type=file]').setInputFiles(chapter);
	await page.getByRole('button', { name: 'Open Chapter 5.pdf' }).waitFor();
	await page.locator('#message').fill('Why does the cell swell?');
	await send(page).click();
	await page.getByText('Please try again.').waitFor();
	refuse = false;
	await page.getByRole('button', { name: /again/i }).click();
	await expect.poll(() => posts.length).toBe(1);
	assert.equal(posts[0].body.page?.name, 'Chapter 5.pdf');
});

test('a message never leaves without the page beside it: while who is here is unknown, Send waits', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	await expect(send(page)).toBeEnabled();
	await page.route('**/api/session', (route) => route.fulfill({ status: 503, json: {} }));
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await expect(send(page)).toBeDisabled();
	await page.locator('#message').press('Control+Enter');
	assert.equal(posts.length, 0);
	await signedInAs(page, { userId });
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await send(page).click();
	await expect.poll(() => posts.at(-1)?.body.page).toMatchObject({ name: 'Pasted words', text: verse });
});

test('a message sent before the page knows who is here waits for the answer, and goes to nobody else', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	let answer;
	const slow = new Promise((resolve) => { answer = resolve; });
	await page.route('**/api/session', async (route) => { await slow; await route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId: 'someone-else' } }); });
	// The press lands in the first moment, before a slow check covers the tray.
	await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.querySelector('#chat').requestSubmit(); });
	await page.waitForTimeout(400);
	assert.equal(posts.length, 0);
	await Promise.all([page.waitForEvent('load'), answer()]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
	assert.equal(posts.length, 0);
});

test('one press during a quick check still sends, once', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	await signedInAs(page, { userId });
	await page.evaluate(() => { window.dispatchEvent(new Event('focus')); const form = document.querySelector('#chat'); form.requestSubmit(); form.requestSubmit(); });
	await expect.poll(() => posts.length).toBe(1);
	await page.waitForTimeout(300);
	assert.deepEqual(posts.map(({ body }) => body.page?.text), [verse]);
});

test('words that reached the server before its answer was lost do not wait on Home for another message', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	await page.route('**/api/agents/**', (route) => route.request().method() === 'POST' ? route.abort() : route.fallback());
	await send(page).click();
	await page.getByRole('button', { name: 'Reconnect' }).waitFor();
	const id = await conversationIn(page);
	const pageId = await page.evaluate(() => JSON.parse(sessionStorage.getItem('socratink-tray')).id);
	await answered(page, id, { id: pageId, name: 'Pasted words' });
	await page.reload();
	await expect(page.locator('#active-turn')).toContainText('What returns it?');
	await expect.poll(() => page.evaluate(() => sessionStorage.getItem('socratink-tray') ?? '')).not.toContain('return 42');
	assert.equal(posts.length, 0);
});

test('a press of Send is for the page that lay there: one swapped while who is here is unknown needs its own press', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	let answer;
	const slow = new Promise((resolve) => { answer = resolve; });
	await page.route('**/api/session', async (route) => { await slow; await route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId } }); });
	await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.querySelector('#chat').requestSubmit(); document.querySelector('.tray-actions .tray-key').click(); });
	await drag(page, 'drop');
	answer();
	await page.getByRole('button', { name: 'Open notes.txt' }).waitFor();
	await page.waitForTimeout(300);
	assert.equal(posts.length, 0);
	await send(page).click();
	await expect.poll(() => posts.map(({ body }) => body.page?.name)).toEqual(['notes.txt']);
});

for (const [what, before, after, sent, back] of [
	['a page swapped', layWords, async (page) => { await takeOut(page); await drag(page, 'drop'); }, ['Why 42?', 'notes.txt']],
	['a page taken out', layWords, takeOut, ['Why 42?', undefined]],
	['a page added', async () => {}, layWords, ['Why 42?', 'Pasted words']],
	['Home left', layWords, (page) => page.getByRole('button', { name: 'Recursion', exact: true }).click(), ['Why 42?', 'Pasted words'], (page) => page.goBack()],
	['words changed', async () => {}, (page) => page.locator('#message').fill('Why 43?'), ['Why 43?', undefined]],
]) test(`${what} while Send waits for the opening needs its own press`, async (t) => {
	const { page, posts } = await openApp(t, { fresh: true, init: () => {
		const { fetch } = window;
		const held = new Promise((resolve) => { window.openingAnswers = resolve; });
		window.fetch = async (...args) => { if (String(args[0]).endsWith('/opening')) await held; return fetch(...args); };
	} });
	await begin(page).waitFor();
	await before(page);
	await page.locator('#message').fill('Why 42?');
	await page.locator('#message').press('Control+Enter');
	await after(page);
	await page.waitForTimeout(300);
	assert.equal(posts.length, 0);
	await page.evaluate(() => window.openingAnswers());
	await page.waitForTimeout(500);
	assert.equal(posts.length, 0);
	await back?.(page);
	await send(page).click();
	await expect.poll(() => posts.map(({ body }) => [body.body, body.page?.name])).toEqual([sent]);
});

test('a message never leaves without a file still being read, not even from the keyboard', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await signedInAs(page, { userId });
	await page.locator('#message').fill('Read this');
	let read;
	const slow = new Promise((resolve) => { read = resolve; });
	// The PDF reader itself comes late, and then can't open the file.
	await page.route('**/assets/*pdf*', async (route) => { await slow; await route.continue(); });
	await page.locator('.tray input[type=file]').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
	await page.getByRole('button', { name: 'Reading broken.pdf' }).waitFor();
	let answer;
	const known = new Promise((resolve) => { answer = resolve; });
	await page.route('**/api/session', async (route) => { await known; await route.fallback(); });
	await page.locator('#message').press('Control+Enter');
	read();
	await expect(folder(page)).toBeHidden();
	answer();
	await page.waitForTimeout(500);
	assert.equal(posts.length, 0);
});

test('words edited while Send again waits to know who is here are not sent as they were', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await signedInAs(page, { userId });
	let refuse = true;
	await page.route('**/api/agents/**', (route) => route.request().method() === 'POST' && refuse
		? route.fulfill({ status: 503, json: { error: { type: 'due_lookup_failed', message: 'Please try again.' } } }) : route.fallback());
	await page.locator('#message').fill('Why 42?');
	await send(page).click();
	await page.getByText('Please try again.').waitFor();
	refuse = false;
	let answer;
	const known = new Promise((resolve) => { answer = resolve; });
	await page.route('**/api/session', async (route) => { await known; await route.fallback(); });
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.getByRole('button', { name: /again/i }).click();
	await page.locator('#message').fill('Why 43?');
	answer();
	await page.waitForTimeout(500);
	assert.equal(posts.length, 0);
	await page.getByRole('button', { name: /again/i }).click();
	await expect.poll(() => posts.map(({ body }) => [body.body, body.page?.name])).toEqual([['Why 43?', 'Pasted words']]);
});

test('a page refused because another tab began the chat goes back to its field, and Send again sends the words alone', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	let refuse = true;
	await page.route('**/api/agents/**', (route) => route.request().method() === 'POST' && refuse
		? route.fulfill({ status: 400, json: { error: { type: 'page_too_late', message: 'This chat has already begun.' } } }) : route.fallback());
	await send(page).click();
	await page.getByText('This chat has already begun.').waitFor();
	assert.equal((await kept(page)).draft, verse);
	refuse = false;
	await page.getByRole('button', { name: /again/i }).click();
	await expect.poll(() => posts.length).toBe(1);
	assert.equal(posts[0].body.page, undefined);
});

test('another tab’s page in the same chat is not taken for this one, so these words are kept', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	await page.route('**/api/agents/**', (route) => route.request().method() === 'POST' ? route.abort() : route.fallback());
	await send(page).click();
	await page.getByRole('button', { name: 'Reconnect' }).waitFor();
	await answered(page, await conversationIn(page), { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Pasted words' });
	await page.reload();
	await expect(page.locator('#active-turn')).toContainText('What returns it?');
	await expect.poll(() => kept(page)).toMatchObject({ draft: verse });
	assert.equal((await kept(page)).words, undefined, 'and they do not go with the next message there');
});

test('words that may have been sent go back to their field, not beside a message in another chat', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await page.locator('#message').fill('Why 42?');
	await page.route('**/api/agents/**', (route) => route.request().method() === 'POST' ? route.abort() : route.fallback());
	await send(page).click();
	await page.getByRole('button', { name: 'Reconnect' }).waitFor();
	await page.evaluate(() => { const key = Object.keys(localStorage).find((each) => localStorage[each].startsWith('discovery-test:')); localStorage[key] = 'discovery-test:another'; });
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await expect(tray.getByRole('textbox')).toHaveValue(verse);
});

test('pasted words too long for the tutor keep their rest in the tray after the first part is sent', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await tray.getByRole('textbox').fill(`${'a'.repeat(maxPageLength)} THE END`);
	await tray.getByRole('button', { name: 'Add text' }).click();
	await expect(tray.getByText('The rest stays here, under Paste words.')).toBeVisible();
	await tray.getByRole('button', { name: 'Done' }).click();
	await page.locator('#message').fill('What is this?');
	await send(page).click();
	await expect.poll(() => posts.at(-1)?.body.page?.text.length).toBe(maxPageLength);
	await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('socratink-tray') ?? '{}').draft)).toBe(' THE END');
});

test('a PDF whose pages are partly scans says how many had no words, and stays open to say it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.locator('.tray-open').click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.locator('input[type=file]').setInputFiles({ ...chapter, buffer: pdfOf(['The cover of a book about water', '12', '']) });
	await expect(tray.getByText('2 of these 3 pages have little or no text the tutor can read. They may be scans or pictures.')).toBeVisible();
});

test('a book longer than the tutor can read says which pages it gets, and can start at another one', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const book = pdfOf(Array.from({ length: 9 }, (_, index) => `Page ${index + 1} ${'word '.repeat(4_000)}`));
	await page.locator('.tray-open').click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.locator('input[type=file]').setInputFiles({ ...chapter, name: 'Biology.pdf', buffer: book });
	await expect(tray.getByText('The tutor gets pages 1 to 2 of 9.')).toBeVisible();
	await tray.getByLabel('Start at page').fill('9');
	await tray.getByRole('button', { name: 'Set' }).click();
	await expect(tray.getByText('The tutor gets page 9 of 9.')).toBeVisible();
	await tray.getByRole('button', { name: 'Done' }).click();
	await page.locator('#message').fill('What is this about?');
	await send(page).click();
	await expect.poll(() => posts.at(-1)?.body.page?.text.slice(0, 11)).toBe('Page 9 word');
	assert.ok(posts.at(-1).body.page.text.length <= maxPageLength);
});

test('a file the tutor cannot read is refused with a way on, and the tray stays empty', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.locator('.tray-open').click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	for (const [name, mimeType, buffer, says] of [
		['notes.jpg', 'image/jpeg', Buffer.from('x'), /can’t read photos yet/],
		['essay.docx', 'application/msword', Buffer.from('x'), /Save it as a PDF/],
		['scan.pdf', 'application/pdf', pdfOf(['', '']), /may be a scan/],
		['broken.pdf', 'application/pdf', Buffer.from('not a pdf'), /couldn’t open this PDF/],
		['blank.txt', 'text/plain', Buffer.from(' \n'), /no words/],
	]) {
		await tray.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
		await expect(tray.getByRole('alert')).toHaveText(says);
		await expect(tray.getByRole('button', { name: 'Choose a file' })).toBeVisible();
	}
});

test('words being pasted are kept when the tray shuts, and go back to their field when taken out', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	const field = tray.getByRole('textbox');
	await expect(field).toBeFocused();
	await expect(tray.getByRole('button', { name: 'Add text' })).toBeDisabled();
	await field.fill('Osmosis is the movement of water.');
	await page.keyboard.press('Escape');
	await add(page).click();
	await expect(field).toHaveValue('Osmosis is the movement of water.');
	await tray.getByRole('button', { name: 'Add text' }).click();
	await expect(tray).toBeHidden();
	await folder(page).click();
	await expect(tray.locator('.tray-sheet')).toHaveText('Osmosis is the movement of water.');
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await expect(field).toHaveValue('Osmosis is the movement of water.');
});

const verse = '\n    return 42\n';

async function layWords(page) {
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await tray.getByRole('textbox').fill(verse);
	await tray.getByRole('button', { name: 'Add text' }).click();
	await expect(tray).toBeHidden();
}

test('words in the tray outlast a reload exactly as pasted, and once taken out and cleared they stay gone', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	// Every way from a conversation back to Home is a reload (switchChatConversation).
	await page.reload();
	await page.getByRole('button', { name: 'Open Pasted words' }).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await expect(tray.getByRole('textbox')).toHaveValue(verse);
	await tray.getByRole('textbox').fill('');
	await page.reload();
	await expect(add(page)).toBeVisible();
	await add(page).click();
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await expect(tray.getByRole('textbox')).toHaveValue('');
});

/** The session answers as `user` from now on, as it does once another tab signs in. */
const signedInAs = (page, user) => page.route('**/api/session', (route) => route.fulfill({ json: { kind: 'registered', library: true, aliases: [], ...user } }));

/** What the tray's key says it holds; the key is on the page on every Home, in view or not. */
const holds = (page) => page.locator('.tray-open');

test('another learner signing in from a second tab never finds what the last one left in the tray', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await signedInAs(page, { userId: 'someone-else' });
	await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
	await expect(page.getByText('return 42')).toHaveCount(0);
});

test('an empty tray left open under one account never keeps the next learner’s words for it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await signedInAs(page, { userId: 'someone-else' });
	await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
});

test('words put in before the page notices someone else is here are kept for nobody else', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await signedInAs(page, { userId: 'someone-else' });
	await layWords(page);
	await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
	assert.ok(!(await page.evaluate(() => JSON.stringify(sessionStorage))).includes('return 42'));
	await signedInAs(page, { userId });
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
});

test('while a slow page finds out who is here, the tray covers what is in it and still takes a file', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	let slow;
	await page.route('**/api/session', async (route) => {
		await slow;
		await route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId } });
	});
	const slowSession = async () => {
		let answer;
		slow = new Promise((resolve) => { answer = resolve; });
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		return answer;
	};
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await layWords(page);
	let answer = await slowSession();
	await folder(page).click();
	await expect(tray.getByText('One moment.')).toBeVisible();
	assert.ok(!(await page.locator('body').innerHTML()).includes('return 42'));
	await expect(tray.getByRole('button', { name: 'Take it out' })).toHaveCount(0);
	answer();
	await expect(tray.locator('.tray-sheet')).toContainText('return 42');
	await tray.getByRole('button', { name: 'Take it out' }).click();
	answer = await slowSession();
	await expect(tray.getByText('One moment.')).toBeVisible();
	await expect(tray.getByRole('textbox')).toHaveCount(0);
	await tray.locator('input[type=file]').setInputFiles(chapter);
	await expect(tray.getByText('Chapter 5.pdf')).toHaveCount(0);
	answer();
	// The tray stays open or shuts, by whether the file was read before the answer came: either way it is in.
	await expect(folder(page)).toHaveAttribute('aria-label', 'Open Chapter 5.pdf');
});

test('a slow check that a newer one has overtaken neither covers the tray nor empties it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	let answer;
	const slow = new Promise((resolve) => { answer = resolve; });
	let asked = 0;
	await page.route('**/api/session', async (route) => {
		const first = !asked++;
		if (first) await slow;
		await route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId: first ? 'someone-before' : userId } });
	});
	await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
	await page.waitForTimeout(400);
	const full = page.getByRole('button', { name: 'Open Pasted words' });
	await expect(full).toBeVisible();
	answer();
	await page.waitForTimeout(200);
	await expect(full).toBeVisible();
	assert.equal(asked, 2);
});

test('a check that fails keeps the tray covered until Try again finds the same learner', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	let fails = true;
	await page.route('**/api/session', (route) => fails ? route.fulfill({ status: 503, json: {} })
		: route.fulfill({ json: { kind: 'registered', library: true, aliases: [], userId } }));
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await folder(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await expect(tray.getByText('Socratink couldn’t check who’s here. Your pages are safe.')).toBeVisible();
	assert.ok(!(await page.locator('body').innerHTML()).includes('return 42'));
	fails = false;
	await tray.getByRole('button', { name: 'Try again' }).click();
	await expect(tray.locator('.tray-sheet')).toContainText('return 42');
});

test('words this browser cannot keep say so, and leaving asks first', async (t) => {
	const { page } = await openApp(t, { fresh: true, init: () => {
		const keep = Storage.prototype.setItem;
		Storage.prototype.setItem = function setItem(key, value) {
			if (key === 'socratink-tray') throw new DOMException('full', 'QuotaExceededError');
			keep.call(this, key, value);
		};
	} });
	await begin(page).waitFor();
	await layWords(page);
	const full = page.getByRole('button', { name: 'Open Pasted words' });
	await full.click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await expect(tray.getByText('This browser couldn’t keep these words. Opening a library topic takes them out.')).toBeVisible();
	const asked = page.waitForEvent('dialog');
	const leaving = page.evaluate(() => location.reload()).catch(() => {});
	const question = await asked;
	assert.equal(question.type(), 'beforeunload');
	await question.dismiss();
	await leaving;
	await expect(tray.locator('.tray-sheet')).toContainText('return 42');
});

test('a guest who signs in keeps the words in their tray', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await layWords(page);
	await signedInAs(page, { userId: 'signed-in', aliases: [userId] });
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.reload();
	await expect(folder(page)).toHaveAttribute('aria-label', 'Open Pasted words');
	// Taken out as the account, they do not come back from a copy the guest left.
	await folder(page).evaluate((key) => key.click());
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await tray.getByRole('textbox').fill('');
	await page.reload();
	await expect(holds(page)).toHaveAttribute('aria-label', 'Add pages');
});

test('a dropped file lands in the tray instead of opening over the page, and a second one never replaces it', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	assert.equal(await drag(page, 'dragover'), true);
	await expect(tray.getByText('Let go to lay it here.')).toBeVisible();
	await drag(page, 'dragleave');
	await expect(tray).toBeHidden();
	await drag(page, 'dragover');
	assert.equal(await drag(page, 'drop'), true);
	await expect(tray).toBeHidden();
	await expect(page.getByRole('button', { name: 'Open notes.txt' })).toBeVisible();
	await drag(page, 'dragover');
	await drag(page, 'drop', 'other.txt');
	await expect(tray.getByRole('alert')).toHaveText(/one thing at a time/);
	await expect(tray.getByText('notes.txt', { exact: true })).toBeVisible();
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await drag(page, 'drop', 'empty.txt', '');
	await expect(tray.getByRole('alert')).toHaveText(/empty/);
});

test('a file dropped while the menu is open leaves the tray shut and does not open over the page', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.getByRole('button', { name: 'Menu' }).first().click();
	await page.getByRole('dialog', { name: 'Menu' }).waitFor();
	assert.equal(await drag(page, 'dragover'), true);
	assert.equal(await drag(page, 'drop'), true);
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeHidden();
});

test('Home with the cards has one drawer at its foot, and the key in it opens the same tray', async (t) => {
	const { page } = await openApp(t, { fresh: true, viewport: { width: 320, height: 640 } });
	await begin(page).waitFor();
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	await expect(page.locator('.tray-lip')).toBeHidden();
	await page.getByRole('button', { name: 'Or name your own' }).click();
	const key = page.locator('.tray-open');
	await key.click();
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(key).toBeInViewport();
});

test('the tray leaves with Home when a conversation begins', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	await page.locator('#message').fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(begin(page)).toBeHidden();
	await expect(add(page)).toHaveCount(0);
	assert.equal(await drag(page, 'dragover'), false);
	await expect(page.getByRole('dialog', { name: 'Your pages' })).toBeHidden();
});

test('a file is described by its ending and size', () => {
	assert.equal(describeFile({ name: 'notes.docx', size: 41_200 }), 'DOCX, 41 KB');
	assert.equal(describeFile({ name: 'README', size: 12 }), '1 KB');
	assert.equal(describeFile({ name: 'Chapter 5.pdf', size: 2_400_000 }), 'PDF, 2.4 MB');
});

const offered = ['Explain which way water moves', 'Know why a cell swells', 'Decide when salt water harms a cell'];
const goalsShown = (page) => page.locator('#message').getAttribute('placeholder');
/** Home with the chapter in the tray, and the goals it offers. */
async function withGoals(t, options = {}) {
	const app = await openApp(t, { fresh: true, goals: () => ({ json: { goals: offered } }), ...options });
	await begin(app.page).waitFor();
	await app.page.locator('.tray input[type=file]').setInputFiles(chapter);
	return app;
}

// The page's goals in the writing field. Failure cases: the learner's own words covered or lost by a goal; a goal sent that
// was not showing; the keyboard caught in the field; goals of a page taken out or swapped; a goal shown while the tray is covered.
test('the page’s goals stand in the empty field one at a time, and Send takes the one showing with its page', async (t) => {
	const read = [];
	const { page, posts } = await withGoals(t, { goals: (body, id) => { read.push([id, body.page.text]); return { json: { goals: offered } }; } });
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	assert.deepEqual(read, [[`${userId}:goals`, 'Osmosis moves water.\n\nIt crosses a membrane.']]);
	await page.getByRole('button', { name: 'Another goal' }).click();
	await expect(field).toHaveAttribute('placeholder', offered[1]);
	await expect(field).toHaveValue('');
	await expect(page.locator('.tray-goal')).toHaveText(`Goal 2 of 3: ${offered[1]}`);
	await expect(send(page)).toBeEnabled();
	await send(page).click();
	await expect(page.locator('.turn.you')).toContainText(offered[1]);
	assert.deepEqual(posts.map(({ body }) => [body.body, body.page?.name]), [[offered[1], 'Chapter 5.pdf']]);
	await expect(page.locator('.tray-more')).toBeHidden();
	await expect(folder(page)).toBeHidden();
});

test('Return and a space on a goal leave it standing, before and after it arrives, and Send still takes it', async (t) => {
	let answer;
	const { page, posts } = await withGoals(t, { goals: () => new Promise((resolve) => { answer = () => resolve({ json: { goals: offered } }); }) });
	const field = page.locator('#message');
	await field.focus();
	await expect.poll(() => Boolean(answer)).toBe(true);
	await page.keyboard.press('Enter');
	answer();
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await expect(field).toHaveValue('');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Space');
	await expect(field).toHaveValue('');
	await expect(page.locator('.tray-more')).toBeVisible();
	assert.equal(posts.length, 0);
	await send(page).click();
	await expect.poll(() => posts.map(({ body }) => body.body)).toEqual([offered[0]]);
});

test('a goal over several lines stands clear of Send, even where the browser does not size the field for faint words', async (t) => {
	const long = 'Explain why a chart of someone else’s essays cannot show what one student knows';
	const { page } = await withGoals(t, { goals: () => ({ json: { goals: [long, 'Say it'] } }), viewport: { width: 375, height: 640 } });
	const field = page.locator('#message');
	await page.addStyleTag({ content: '#message:placeholder-shown { field-sizing: fixed !important; height: auto; }' });
	await page.setViewportSize({ width: 360, height: 640 });
	await expect(field).toHaveAttribute('placeholder', long);
	const height = async () => (await field.boundingBox()).height;
	const faint = await height();
	await field.focus();
	await page.keyboard.press('ArrowRight');
	await expect(field).toHaveValue(long);
	assert.equal(faint, await height());
	await field.fill('');
	await expect.poll(height).toBe(faint);
	await page.getByRole('button', { name: 'Another goal' }).click();
	await expect.poll(height).toBeLessThan(faint);
});

test('the longest goal in a wide script stands clear of Send on the shortest phone, and still does when the text grows', async (t) => {
	const wide = '解释为什么别人文章的图表不能说明一个学生真正知道什么'.repeat(4).slice(0, 80);
	const { page } = await withGoals(t, { goals: () => ({ json: { goals: [wide] } }), viewport: { width: 320, height: 568 } });
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', wide);
	// The words' own height, from a plain block set like the field, against the room above the mic and Send.
	const spare = () => field.evaluate((input) => {
		const css = getComputedStyle(input);
		const words = document.createElement('div');
		words.textContent = input.placeholder;
		words.style.cssText = `position:absolute;font:${css.font};letter-spacing:${css.letterSpacing};width:${input.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)}px`;
		document.body.append(words);
		const bottom = input.getBoundingClientRect().top + parseFloat(css.paddingTop) + words.getBoundingClientRect().height;
		words.remove();
		return Math.min(...['#send', '.composer-footer'].map((part) => document.querySelector(part)).filter(Boolean).map((part) => part.getBoundingClientRect().top)) - bottom;
	});
	await expect.poll(spare).toBeGreaterThanOrEqual(0);
	await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
	await expect.poll(spare).toBeGreaterThanOrEqual(0);
});

test('Tab turns the goals and leaves the field after the last one, and Shift Tab always leaves', async (t) => {
	const { page } = await withGoals(t);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await field.focus();
	await page.keyboard.press('Shift+Tab');
	await expect(field).not.toBeFocused();
	await field.focus();
	for (const goal of offered.slice(1)) {
		await page.keyboard.press('Tab');
		await expect(field).toHaveAttribute('placeholder', goal);
		await expect(field).toBeFocused();
	}
	await page.keyboard.press('Tab');
	await expect(field).not.toBeFocused();
	await field.focus();
	await field.fill('Why salt?');
	await page.keyboard.press('Tab');
	await expect(field).not.toBeFocused();
});

test('The right arrow puts the goal in the field as the learner’s words, and their own words always come first', async (t) => {
	const { page, posts } = await withGoals(t);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await field.focus();
	await page.keyboard.press('ArrowRight');
	await expect(field).toBeFocused();
	await expect(field).toHaveValue(offered[0]);
	await page.keyboard.type(' in a plant');
	await expect(page.getByRole('button', { name: 'Another goal' })).toBeHidden();
	await field.fill('Why salt?');
	await send(page).click();
	await expect(page.locator('.turn.you')).toContainText('Why salt?');
	assert.deepEqual(posts.map(({ body }) => body.body), ['Why salt?']);
});

test('the folder comes and goes without moving the field or the shelf', async (t) => {
	const { page } = await openApp(t, { fresh: true, goals: () => ({ json: { goals: offered } }) });
	await begin(page).waitFor();
	const places = () => page.evaluate(() => ['#chat', '#home-shelf'].map((part) => document.querySelector(part).getBoundingClientRect().top));
	const before = await places();
	await page.locator('.tray input[type=file]').setInputFiles(chapter);
	await expect(page.locator('#message')).toHaveAttribute('placeholder', offered[0]);
	await expect(folder(page)).toBeVisible();
	await expect(page.locator('.begin-line')).toBeHidden();
	assert.deepEqual(await places(), before);
	await takeOut(page);
	await expect(folder(page)).toBeHidden();
	await expect(page.locator('.begin-line')).toBeVisible();
	assert.deepEqual(await places(), before);
});

test('the pages under the field give a finger 44px, on Begin and in the cards’ drawer', async (t) => {
	const { page } = await withGoals(t);
	const reach = () => page.locator('.tray-more').evaluate((key) => {
		const { left, width, top, height } = key.getBoundingClientRect();
		let hit = 0;
		for (let y = Math.ceil(top); y < top + height; y += 1) if (document.elementFromPoint(left + width - 60, y)?.closest('.tray-more')) hit += 1;
		return hit;
	});
	await expect(page.locator('.tray-more')).toBeVisible();
	assert.ok(await reach() >= 43, `${await reach()}px on Begin`);
	await page.getByRole('button', { name: 'See all' }).click();
	await page.getByRole('button', { name: 'Or name your own' }).click();
	await expect(page.locator('.tray-more')).toBeInViewport();
	await page.waitForTimeout(400);
	assert.ok(await reach() >= 43, `${await reach()}px in the drawer`);
});

test('words taken from a goal show at once, though the goal was still coming up', async (t) => {
	const { page } = await withGoals(t);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	assert.equal(await field.evaluate((input) => new Promise((resolve) => {
		new MutationObserver(() => requestAnimationFrame(() => {
			input.focus();
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
			resolve([input.value, input.getAnimations().filter((ink) => ink.playState === 'running' && !(ink instanceof CSSTransition)).length].join());
		})).observe(input, { attributeFilter: ['placeholder'] });
		document.querySelector('.tray-more').click();
	})), `${offered[1]},0`);
});

test('goals that come late leave words being written alone', async (t) => {
	let answer;
	const { page } = await withGoals(t, { goals: () => new Promise((resolve) => { answer = resolve; }) });
	const field = page.locator('#message');
	await expect(page.getByText('Reading it for goals')).toBeVisible();
	await expect(send(page)).toBeDisabled();
	await field.fill('Why salt?');
	answer({ json: { goals: offered } });
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await expect(field).toHaveValue('Why salt?');
});

for (const [what, goals, said] of [['a page with no goals in it', { json: { goals: [] } }, 'No goals to suggest. Say it your own way.'],
	['a page that could not be read for them', { status: 503, json: {} }, 'It couldn’t be read for goals. Say it your own way.']]) test(`${what} says so, and the field works as before`, async (t) => {
	const { page } = await withGoals(t, { goals: () => goals });
	await expect(page.getByText(said)).toBeVisible();
	await expect(page.locator('#message')).toHaveAttribute('placeholder', 'What doesn’t make sense yet?');
	await expect(send(page)).toBeDisabled();
});

test('goals of a page taken out never come back for the next one', async (t) => {
	const answers = [];
	const { page } = await withGoals(t, { goals: () => new Promise((resolve) => { answers.push(resolve); }) });
	await expect(page.getByText('Reading it for goals')).toBeVisible();
	await takeOut(page);
	await expect(page.locator('.tray-goal')).toBeEmpty();
	// The folder that opened the tray is gone, so the + has the focus.
	await expect(page.locator('.tray-open')).toBeFocused();
	await layWords(page);
	await expect.poll(() => answers.length).toBe(2);
	answers[1]({ json: { goals: ['Explain why 42'] } });
	await expect(page.locator('#message')).toHaveAttribute('placeholder', 'Explain why 42');
	answers[0]({ json: { goals: offered } });
	await page.waitForTimeout(100);
	assert.equal(await goalsShown(page), 'Explain why 42');
});

test('a covered tray shows no goal of what is in it, and sends none', async (t) => {
	const { page, posts } = await withGoals(t);
	await expect(page.locator('#message')).toHaveAttribute('placeholder', offered[0]);
	await page.route('**/api/session', (route) => route.fulfill({ status: 503, json: {} }));
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await expect(page.locator('#message')).not.toHaveAttribute('placeholder', offered[0]);
	await expect(page.locator('.tray-goal')).toBeEmpty();
	await expect(page.locator('.tray-more')).toHaveCount(0);
	await expect(send(page)).toBeDisabled();
	assert.equal(posts.length, 0);
});

test('a swipe on the field turns the goals', async (t) => {
	const { page } = await withGoals(t);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	const swipe = (from, to) => field.evaluate((input, [from, to]) => {
		for (const [type, x] of [['touchstart', from], ['touchend', to]]) {
			const touch = new Touch({ identifier: 1, target: input, clientX: x, clientY: 300 });
			input.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [touch], changedTouches: [touch], bubbles: true }));
		}
	}, [from, to]);
	await swipe(250, 120);
	await expect(field).toHaveAttribute('placeholder', offered[1]);
	await swipe(120, 250);
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await swipe(200, 180);
	await expect(field).toHaveAttribute('placeholder', offered[0]);
});

test('Done adds the words just pasted, but not words just taken out', async (t) => {
	const { page, asked } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const reads = () => asked.filter((each) => each.endsWith('/goals')).length;
	await add(page).click();
	const tray = page.getByRole('dialog', { name: 'Your pages' });
	const done = tray.getByRole('button', { name: 'Done' });
	await tray.getByRole('button', { name: 'Paste words' }).click();
	await tray.getByRole('textbox').fill('Osmosis moves water.');
	await done.click();
	await expect(folder(page)).toBeVisible();
	await expect.poll(reads).toBe(1);
	await folder(page).click();
	await tray.getByRole('button', { name: 'Take it out' }).click();
	await done.click();
	await expect(tray).toBeHidden();
	await expect(folder(page)).toBeHidden();
	assert.equal(reads(), 1);
	await add(page).click();
	await expect(tray.getByRole('textbox')).toHaveValue('Osmosis moves water.');
	await tray.getByRole('textbox').fill('Osmosis moves water in.');
	await done.click();
	await expect(folder(page)).toBeVisible();
});

test('pasted words keep their goals through a reload, and only while they are in', async (t) => {
	const { page, posts, asked } = await openApp(t, { fresh: true, goals: () => ({ json: { goals: offered } }) });
	await begin(page).waitFor();
	await layWords(page);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await page.reload();
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	await page.getByRole('button', { name: 'Another goal' }).click();
	await expect(field).toHaveAttribute('placeholder', offered[1]);
	assert.equal(asked.filter((each) => each.endsWith('/goals')).length, 1);
	await send(page).click();
	await expect.poll(() => posts.map(({ body }) => [body.body, body.page?.text])).toEqual([[offered[1], verse]]);
	await expect.poll(() => page.evaluate(() => sessionStorage.getItem('socratink-tray') ?? '')).not.toContain(offered[0]);
});

test('a browser with no room left for the goals still keeps the pasted words', async (t) => {
	let answer;
	const { page } = await openApp(t, { fresh: true, goals: () => new Promise((resolve) => { answer = () => resolve({ json: { goals: offered } }); }) });
	await begin(page).waitFor();
	await layWords(page);
	await expect.poll(() => Boolean(answer)).toBe(true);
	await page.evaluate(() => {
		let size = 1 << 22;
		while (size >= 1) try { sessionStorage.setItem(`full-${sessionStorage.length}`, 'x'.repeat(size)); } catch { size >>= 1; }
	});
	answer();
	await expect(page.locator('#message')).toHaveAttribute('placeholder', offered[0]);
	await page.reload();
	await page.getByRole('button', { name: 'Open Pasted words' }).click();
	await page.getByRole('button', { name: 'Take it out' }).click();
	await expect(page.getByRole('textbox', { name: 'The words you’re studying' })).toHaveValue(verse);
});

test('kept goals that are not goals are dropped, and the words stay', async (t) => {
	const { page, asked } = await openApp(t, { fresh: true, goals: () => ({ json: { goals: offered } }) });
	await begin(page).waitFor();
	await layWords(page);
	const field = page.locator('#message');
	await expect(field).toHaveAttribute('placeholder', offered[0]);
	for (const goals of [[{ goal: 'Explain water' }], 'Explain water', [' '], ['x'.repeat(81)]]) {
		await page.evaluate((kept) => sessionStorage.setItem('socratink-tray', JSON.stringify({ ...JSON.parse(sessionStorage.getItem('socratink-tray')), goals: kept })), goals);
		await page.reload();
		await expect(page.getByRole('button', { name: 'Open Pasted words' })).toBeVisible();
		await expect(field).toHaveAttribute('placeholder', 'What doesn’t make sense yet?');
		await expect(send(page)).toBeDisabled();
	}
	assert.equal(asked.filter((each) => each.endsWith('/goals')).length, 1);
});

test('words that come back after a reload are not sent for goals again', async (t) => {
	const { page, asked } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const reads = () => asked.filter((each) => each.endsWith('/goals')).length;
	await layWords(page);
	await expect.poll(reads).toBe(1);
	await page.reload();
	await expect(page.getByRole('button', { name: 'Open Pasted words' })).toBeVisible();
	await expect(page.locator('#message')).toBeEnabled();
	await page.waitForTimeout(200);
	assert.equal(reads(), 1);
});

test('a page laid in while who is here is being checked is not read for goals until the check is done', async (t) => {
	const { page, asked } = await openApp(t, { fresh: true });
	await begin(page).waitFor();
	const reads = () => asked.filter((each) => each.endsWith('/goals')).length;
	let answer;
	await page.route('**/api/session', (route) => new Promise((resolve) => { answer = (reply) => resolve(route.fulfill(reply)); }));
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.locator('.tray input[type=file]').setInputFiles(chapter);
	await page.waitForTimeout(400);
	assert.equal(reads(), 0);
	answer({ json: { userId, aliases: [], kind: 'guest', library: true } });
	await expect.poll(reads).toBe(1);
});

test('goals that land while a library topic is open can be sent back on Home', async (t) => {
	let answer;
	const { page, posts } = await withGoals(t, { goals: () => new Promise((resolve) => { answer = resolve; }) });
	await expect(page.getByText('Reading it for goals')).toBeVisible();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(lip(page)).toBeHidden();
	answer({ json: { goals: offered } });
	await page.waitForTimeout(200);
	await page.goBack();
	await expect(page.locator('#message')).toHaveAttribute('placeholder', offered[0]);
	await expect(send(page)).toBeEnabled();
	await send(page).click();
	await expect.poll(() => posts.length).toBe(1);
	assert.equal(posts[0].body.body, offered[0]);
});
