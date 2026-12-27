// Failure case: the conversation loads after the library, and the writing box shows at the foot of an empty page,
// then jumps up into Home. A chat's own box never jumps either.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { expect, homeHeading, openApp, userId } from './home-browser.mjs';

/** Each place the writing box stood while it could be seen. */
const watchBox = () => {
	window.boxTops = [];
	const look = () => {
		const box = document.querySelector('#chat');
		const styled = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim() !== '';
		const top = styled && box?.checkVisibility({ visibilityProperty: true }) && Math.round(box.getBoundingClientRect().top);
		if (typeof top === 'number' && window.boxTops.at(-1) !== top) window.boxTops.push(top);
		requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
};

test('Home\'s writing box shows only where it stays, however late the conversation', async (t) => {
	const { page } = await openApp(t, { late: { history: 600 }, motion: true, init: watchBox });
	await expect(homeHeading(page)).toBeVisible();
	await page.waitForTimeout(400);
	const tops = await page.evaluate(() => window.boxTops);
	assert.equal(tops.length, 1, `the writing box moved: ${tops.join(', ')}`);
});

test('a chat\'s writing box waits for its words, then stands at the foot', async (t) => {
	const id = `${userId}:chat`;
	const said = (role, text) => ({ role, display: 'visible', submissionId: 'one', parts: [{ type: 'text', text, state: 'done' }] });
	const history = { v: 1, conversationId: id, messages: [said('user', 'Why do tides happen?'), said('assistant', 'What pulls on the sea?')], settlements: [{ submissionId: 'one', outcome: 'completed' }] };
	const { page } = await openApp(t, { late: { history: 600 }, motion: true, chats: { [id]: { history } },
		init: { content: `if (location.protocol === 'http:') localStorage.setItem(${JSON.stringify(appConfig.chatConversationStorageKey)}, ${JSON.stringify(id)}); (${watchBox})();` } });
	await expect(page.getByText('What pulls on the sea?')).toBeVisible();
	await page.waitForTimeout(400);
	const tops = await page.evaluate(() => window.boxTops);
	assert.equal(tops.length, 1, `the writing box moved: ${tops.join(', ')}`);
	assert.ok(tops[0] > 600, `at the foot of the phone, not ${tops[0]}`);
});
