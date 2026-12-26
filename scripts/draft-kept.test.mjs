import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { openApp, placedRooms } from './map-browser.mjs';
import { startOverBrowser } from './start-over-browser.mjs';

// One-room browser walk, 2026-12-25: half-written answers were lost by Back, by Forward and by the logo going Home.
const draft = 'Water moves to the salty side because';
const ready = (page) => page.waitForFunction(() => document.querySelector('#message')?.disabled === false);
const words = (page) => page.locator('#message').inputValue();
const away = (page) => new URL('/login.html', page.url()).href;

test('Back and Forward bring the draft back, as a reload does', async (t) => {
	const ui = await startOverBrowser(t, { history: 'past' });
	const page = await ui.open();
	await page.locator('#message').fill(draft);
	await page.goto(away(page));
	await page.goBack();
	await ready(page);
	assert.equal(await words(page), draft, 'Back');
	await page.locator('#message').fill(`${draft} of the salt`);
	await page.goForward();
	await page.goBack();
	await ready(page);
	assert.equal(await words(page), `${draft} of the salt`, 'Back again, with newer words');
	await page.goto(away(page));
	await page.goto(new URL('/', page.url()).href);
	await ready(page);
	await page.locator('#message').fill(draft);
	await page.goBack();
	await page.goForward();
	await ready(page);
	assert.equal(await words(page), draft, 'Forward');
});

// Chrome opens a duplicated tab as a back or forward step, with a copy of the first tab's storage. The first tab never
// left its page, so its copy holds no mark that a page was left.
test('a duplicated tab does not take the first tab\'s draft', async (t) => {
	const ui = await startOverBrowser(t, { history: 'past' });
	const page = await ui.open();
	await page.locator('#message').fill(draft);
	const copy = await page.evaluate(() => ({ ...sessionStorage }));
	await page.goto(away(page));
	await page.evaluate((copy) => {
		sessionStorage.clear();
		for (const [key, value] of Object.entries(copy)) sessionStorage.setItem(key, value);
	}, copy);
	await page.goBack();
	await ready(page);
	assert.equal(await words(page), '');
});

/** The logo, its sheet's words, then Home. */
async function goHome(page) {
	const before = await page.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
	await page.locator('#home-trigger').click();
	const dialog = page.locator('#start-over-dialog');
	await dialog.waitFor();
	const said = await dialog.locator('[data-slot="dialog-description"]').innerText();
	const plain = await dialog.locator('#start-over-confirm').getAttribute('data-plain');
	const reload = page.waitForEvent('domcontentloaded');
	await dialog.getByRole('button', { name: 'Go to Home', exact: true }).click();
	await reload;
	await ready(page);
	return { before, said, plain };
}
/** Opens a conversation as History does: chosen, then a reload. */
async function reopen(page, id) {
	await page.evaluate((id) => localStorage.setItem('socratink-chat-conversation-id', id), id);
	await page.reload();
	await ready(page);
}

test('going Home keeps the draft with its conversation, and says so', async (t) => {
	const ui = await startOverBrowser(t, { history: 'past' });
	const page = await ui.open();
	await page.locator('#message').fill(draft);
	const { before, said, plain } = await goHome(page);
	assert.equal(said, 'Your unsent text stays with this conversation while this tab is open. Everything you sent is saved. You can open it again from History.');
	assert.equal(plain, 'true', 'nothing is deleted, so the key is not red');
	assert.notEqual(await ui.id(page), before);
	assert.equal(await words(page), '', 'Home starts empty');
	await reopen(page, before);
	assert.equal(await words(page), draft);
});

test('going Home keeps a half-filled question card with its conversation', async (t) => {
	const ui = await startOverBrowser(t, { history: 'card' });
	const page = await ui.open();
	await page.getByLabel('Your reason', { exact: true }).fill(draft);
	const { before, said } = await goHome(page);
	assert.match(said, /^Your question-card work stays with this conversation while this tab is open\. /);
	await reopen(page, before);
	assert.equal(await page.getByLabel('Your reason', { exact: true }).inputValue(), draft);
});

// Review of the branch, 2026-12-25: a plain page load in the same tab ("Back to Socratink" on another page) erased kept card work.
test('kept work outlasts another Socratink page opened in the same tab', async (t) => {
	for (const history of ['card', 'past']) {
		const ui = await startOverBrowser(t, { history });
		const page = await ui.open();
		const field = history === 'card' ? page.getByLabel('Your reason', { exact: true }) : page.locator('#message');
		const detour = async () => {
			await page.goto(away(page));
			await page.goto(new URL('/', page.url()).href);
			await ready(page);
		};
		await field.fill(draft);
		const { before } = await goHome(page);
		await detour();
		await reopen(page, before);
		assert.equal(await field.inputValue(), draft, `${history}: kept with its conversation`);
		await detour();
		assert.equal(await field.inputValue(), draft, `${history}: on the open conversation too`);
	}
});

// A window opened from a page starts with a copy of its storage, but that page was never left.
test('a new window does not take the first tab\'s card work', async (t) => {
	const ui = await startOverBrowser(t, { history: 'card' });
	const page = await ui.open();
	await page.getByLabel('Your reason', { exact: true }).fill(draft);
	const [other] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open(location.href); })]);
	await ready(other);
	assert.equal(await other.getByLabel('Your reason', { exact: true }).inputValue(), '');
	assert.equal(await other.evaluate(() => Object.keys(sessionStorage).some((key) => key.startsWith('socratink-question-draft:'))), false);
});

// Review of the branch, 2026-12-25: half an answer to the next-day check was deleted by the logo, and "Start the check" opened an empty box.
test('going Home from a check nobody answered keeps its words, and starting the check again shows them', async (t) => {
	const due = await placedRooms(t);
	const app = new Hono();
	mountSkillMapRoute(app, due.store, undefined, undefined, { snapshot: async () => ({ revision: 0, messages: [], submissions: [] }) });
	const { page } = await openApp(t, { library: true, due });
	await page.route('**/map/link', async (route) => {
		const id = new URL(route.request().url()).pathname.split('/').at(-3);
		const response = await app.request(`/${id}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: route.request().postData() });
		return route.fulfill({ status: response.status, json: await response.json() });
	});
	const start = async () => {
		await page.getByRole('button', { name: /^Start the check/ }).click();
		await page.locator('.room-opening-question').waitFor();
	};
	await start();
	await page.locator('#message').fill(draft);
	const { said, plain } = await goHome(page);
	assert.equal(said, 'Your unsent text stays with this conversation while this tab is open. Everything you sent is saved. You can open the room again from Home.');
	assert.equal(plain, 'true');
	assert.equal(await words(page), '');
	await start();
	assert.equal(await words(page), draft);
});

// A drafted practice nobody answered yet is not in History and is never opened again, so its words do go.
test('a room chat with no way back still says its words will be deleted', async (t) => {
	const ui = await startOverBrowser(t);
	const page = await ui.open();
	await page.evaluate((id) => localStorage.setItem(`socratink-practice-start:${id}`, JSON.stringify({ roomTitle: 'Osmosis', canDo: 'say why water moves' })), await ui.id(page));
	await page.reload();
	await ready(page);
	await page.locator('#message').fill(draft);
	const { before, said, plain } = await goHome(page);
	assert.match(said, /^Your unsent text in this tab will be deleted\. /);
	assert.equal(plain, null);
	assert.equal(await page.evaluate((id) => sessionStorage.getItem(`socratink-chat-draft:${id}`), before), null);
});
