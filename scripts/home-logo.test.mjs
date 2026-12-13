import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test("on a card's map the logo goes back to the question cards and keeps the composer draft", async (t) => {
	const harness = await menuHarness();
	t.after(() => harness.close());
	const page = await harness.page(t, 500, { library: true });
	const before = await id(page);
	const cards = page.getByRole('list', { name: 'Questions', exact: true });
	await page.locator('#message').fill('My own topic, not sent.');
	await cards.getByRole('button').first().click();
	await page.getByRole('button', { name: 'All questions', exact: true }).waitFor();
	const draft = await page.locator('#message').inputValue();
	await page.locator('#home-trigger').click();
	await cards.waitFor();
	assert.equal(await page.getByRole('button', { name: 'All questions', exact: true }).count(), 0);
	assert.equal(await page.getByRole('dialog').count(), 0, 'Home itself needs no question');
	assert.equal(await page.locator('#message').inputValue(), draft, 'the composer keeps what it held');
	assert.equal(await id(page), before);
});
