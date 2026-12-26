import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp, openTopic } from './home-browser.mjs';
import { menuHarness } from './menu-browser-harness.mjs';
import { startOverBrowser } from './start-over-browser.mjs';

// Jon 2026-12-13: the logo goes Home, and the menu has its own button beside Settings.
// The logo asks first only when unsent work would be lost: the conversation stays in History.

const id = (page) => page.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));

test('the logo is Home and the menu keeps its own opener', async (t) => {
	const ui = await startOverBrowser(t);
	const page = await ui.open();
	const home = page.getByRole('button', { name: 'Home', exact: true });
	assert.equal(await home.getAttribute('id'), 'home-trigger');
	assert.equal(await home.getAttribute('aria-haspopup'), null, 'the logo opens no menu');
	const menu = page.getByRole('button', { name: 'Open menu', exact: true });
	assert.equal(await menu.getAttribute('id'), 'menu-trigger');
	await menu.click();
	await page.getByRole('dialog', { name: 'Menu', exact: true }).waitFor();
});

test('on a blank Home the logo leaves nothing and opens nothing', async (t) => {
	const ui = await startOverBrowser(t);
	const page = await ui.open();
	const before = await id(page);
	await page.locator('#home-trigger').click();
	await page.waitForTimeout(200);
	assert.equal(await id(page), before);
	assert.equal(await page.getByRole('dialog').count(), 0);
});

test('after past turns with nothing unsent the logo goes Home at once', async (t) => {
	const ui = await startOverBrowser(t, { history: 'past' });
	const page = await ui.open();
	const before = await id(page);
	const reload = page.waitForEvent('domcontentloaded');
	await page.locator('#home-trigger').click();
	await reload;
	assert.notEqual(await id(page), before, 'a new, empty conversation is Home');
	assert.equal(await page.locator('#start-over-dialog').count(), 0, 'nothing was at risk, so nothing was asked');
});

test('with unsent text the logo asks first, and Keep keeps the draft', async (t) => {
	const ui = await startOverBrowser(t, { history: 'past' });
	const page = await ui.open();
	const before = await id(page);
	await page.locator('#message').fill('A draft, not sent.');
	await page.locator('#home-trigger').click();
	const dialog = page.locator('#start-over-dialog');
	await dialog.waitFor();
	assert.equal(await dialog.getByRole('heading').innerText(), 'Go to Home?');
	const description = await dialog.locator('[data-slot="dialog-description"]').innerText();
	assert.match(description, /unsent text/);
	assert.doesNotMatch(description, /This conversation will close/, 'the conversation itself stays in History');
	await dialog.getByRole('button', { name: 'Keep this conversation', exact: true }).click();
	await dialog.waitFor({ state: 'detached' });
	assert.equal(await page.locator('#message').inputValue(), 'A draft, not sent.');
	assert.equal(await page.evaluate(() => document.activeElement?.id), 'home-trigger');
	assert.equal(await id(page), before);
	await page.locator('#home-trigger').click();
	await dialog.waitFor();
	const reload = page.waitForEvent('domcontentloaded');
	await dialog.getByRole('button', { name: 'Go to Home', exact: true }).click();
	await reload;
	assert.notEqual(await id(page), before);
});

// Phone dogfood 2026-12-17: a tab the phone had closed left its unsent-work flag, so the logo asked with an empty
// writing field. The words were "Unsent work in other open tabs could be deleted", and Go to Home was red, as a
// delete is. Failure cases: the dialog does not say what is safe; Go to Home is red when nothing here is deleted;
// Go to Home is not red when the learner's own draft will be deleted.
test('a flag from a closed tab: the logo says what is safe in plain words, and Go to Home is red only for a sure loss', async (t) => {
	const ui = await startOverBrowser(t, { history: 'past' });
	const page = await ui.open();
	await page.evaluate(() => localStorage.setItem('socratink-unsent-work:guest-start-over-risk:closed',
		JSON.stringify({ hasWork: true, updatedAt: Date.now() - 300_000 })));
	const dialog = page.locator('#start-over-dialog');
	const colours = () => dialog.evaluate((box) => [...box.querySelectorAll('.start-over-actions button')].map((key) => getComputedStyle(key).color));
	await page.locator('#home-trigger').click();
	await dialog.waitFor();
	assert.equal(await dialog.locator('[data-slot="dialog-description"]').innerText(),
		'If another Socratink tab holds text you did not send, it will be deleted. Everything you sent is saved. You can open it again from History.');
	let [keep, go] = await colours();
	assert.equal(go, keep, 'nothing in this tab is deleted, so Go to Home is a plain key');
	await dialog.getByRole('button', { name: 'Keep this conversation', exact: true }).click();
	await dialog.waitFor({ state: 'detached' });
	await page.locator('#message').fill('A draft, not sent.');
	await page.locator('#home-trigger').click();
	await dialog.waitFor();
	[keep, go] = await colours();
	assert.notEqual(go, keep, 'the draft will be deleted, so Go to Home keeps its red letters');
	assert.match(await dialog.locator('[data-slot="dialog-description"]').innerText(), /^Your unsent text in this tab will be deleted\. .*Everything you sent is saved\. You can open it again from History\.$/);
});

// Swarm S070, 2026-12-26 (prod): a guest typed in a room, sent nothing and pressed Home. The dialog said "Everything you
// sent is saved. You can open it again from History", and History then said "No conversations yet". Failure case: the
// dialog promises History a conversation it will not list.
test('in a room with nothing sent, the logo says the draft will be deleted and promises nothing in History', async (t) => {
	const { page } = await openApp(t, { guest: true });
	await openTopic(page, /calling itself/);
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.locator('#room-opening-question')).toBeVisible();
	await page.locator('#message').fill('A draft, not sent.');
	await page.locator('#home-trigger').click();
	const dialog = page.locator('#start-over-dialog');
	await expect(dialog.getByRole('heading')).toHaveText('Go to Home?');
	await expect(dialog.locator('[data-slot="dialog-description"]')).toHaveText('Your unsent text in this tab will be deleted.');
	await dialog.getByRole('button', { name: 'Keep this conversation', exact: true }).click();
	await expect(page.locator('#message')).toHaveValue('A draft, not sent.');
});

test("on a card's map the logo goes back to Home and keeps the composer draft", async (t) => {
	const harness = await menuHarness();
	t.after(() => harness.close());
	const page = await harness.page(t, 500, { library: true });
	const before = await id(page);
	// A guest with no maps: Home is Begin, and its "See all" opens the question cards.
	const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
	const cards = page.getByRole('list', { name: 'Questions', exact: true });
	await page.locator('#message').fill('My own topic, not sent.');
	await page.getByRole('button', { name: 'See all' }).click();
	await cards.getByRole('button').first().click();
	await page.getByRole('button', { name: 'All questions', exact: true }).waitFor();
	const draft = await page.locator('#message').inputValue();
	await page.locator('#home-trigger').click();
	await begin.waitFor();
	assert.equal(await page.getByRole('button', { name: 'All questions', exact: true }).count(), 0);
	assert.equal(await page.getByRole('dialog').count(), 0, 'Home itself needs no question');
	assert.equal(await page.locator('#message').inputValue(), draft, 'the composer keeps what it held');
	assert.equal(await id(page), before);
});
