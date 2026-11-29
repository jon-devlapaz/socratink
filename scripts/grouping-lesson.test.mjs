import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { expect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { randomId } from '../src/ui/client/random-id.ts';
import { browserAt, buildUI, durableFixture, fractionQuestion, fractions, inDirectory, openApp, payment,
	purchaseQuestion, retryQuestion, staticApp } from './grouping-test-support.mjs';

test('phone grouping uses the issued slip IDs through native Submit', { timeout: 90_000 }, async t => {
	const dir = await inDirectory(t);
	const dist = join(dir, 'site');
	buildUI('build:ui', dist);
	const durable = await durableFixture(t, dir);
	const app = new Hono();
	const userId = randomId();
	app.all(appConfig.sessionPath, c => c.json({ kind: 'guest', userId, aliases: [] }));
	durable.mount(app);
	app.route('/', staticApp(dist));
	const origin = await openApp(t, app);
	for (const { lesson, second, ids, interact, followUp } of [
		{ lesson: payment, second: 1, ids: ['issued-a', 'issued-b'], interact: dragUndoTap, followUp: retryQuestion },
		{ lesson: payment, second: 2, ids: ['issued-a', 'issued-c'], interact: keyboard, followUp: purchaseQuestion },
		{ lesson: fractions, second: 1, ids: ['frac-0', 'frac-1'], interact: tap, followUp: fractionQuestion },
	]) {
		const { page, context } = await browserAt(t, origin, dir);
		try {
			const post = (request) => request.method() === 'POST' && request.url().includes(appConfig.chatAgentPath)
				&& request.postDataJSON()?.kind === 'user';
			await page.goto(origin);
			await page.locator('textarea').fill(lesson === fractions ? 'Teach me fractions.' : 'Teach me payment retries.');
			const [initial] = await Promise.all([page.waitForResponse(response => post(response.request())),
				page.getByRole('button', { name: 'Send message', exact: true }).click()]);
			assert.equal(initial.status(), 202);
			const { submissionId } = await initial.json();
			const conversationId = decodeURIComponent(new URL(initial.url()).pathname.split('/').at(-1));
			const renderer = page.locator('a2ui-react-groupingstack');
			await expect(renderer.getByRole('button', { name: lesson.choices[0].label, exact: true })).toBeVisible();
			const first = renderer.getByRole('button', { name: lesson.choices[0].label, exact: true });
			const other = renderer.getByRole('button', { name: lesson.choices[second].label, exact: true });
			if (interact === dragUndoTap) {
				await page.getByRole('button', { name: 'Submit', exact: true }).tap();
				await expect(page.getByText('Put at least two slips in your stack.')).toBeVisible();
			}
			await interact(page, first, other);
			await expect(renderer.getByRole('group', { name: 'Your stack' }).locator('button')).toHaveCount(2);
			const [submission] = await Promise.all([page.waitForRequest(post),
				page.getByRole('button', { name: 'Submit', exact: true }).tap()]);
			const sent = submission.postDataJSON();
			assert.deepEqual(JSON.parse(sent.cardAnswer.sourceId), [conversationId, submissionId]);
			assert.deepEqual([...sent.cardAnswer.values].sort(), ids);
			assert.equal(sent.cardAnswer.freeform, undefined);
			await expect(page.getByText(followUp, { exact: true })).toBeVisible();
			const stack = page.getByRole('group', { name: 'Submitted stack' });
			await expect(stack.getByText(lesson.choices[0].label, { exact: true })).toBeVisible();
			await expect(stack.getByText(lesson.choices[second].label, { exact: true })).toBeVisible();
			await expect(stack.locator('.stack-slip')).toHaveCount(2);
			if (interact === dragUndoTap) {
				await page.reload();
				await expect(page.getByText(followUp, { exact: true })).toBeVisible();
				await expect(stack.locator('.stack-slip')).toHaveCount(2);
			}
		} finally { await context.close(); }
	}
});

async function tap(_page, first, other) { await first.tap(); await other.tap(); }
async function keyboard(page, first, other) {
	await first.focus(); await page.keyboard.press('Space');
	await expect(first).toBeFocused();
	await other.focus(); await page.keyboard.press('Enter');
}

async function dragUndoTap(page, first, other) {
	const client = await page.context().newCDPSession(page);
	const center = async locator => {
		const { x, y, width, height } = await locator.boundingBox();
		return { x: x + width / 2, y: y + height / 2 };
	};
	const from = await center(other);
	const to = await center(first);
	const gesture = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
	await gesture('touchStart', [from]);
	await gesture('touchMove', [to]);
	await gesture('touchEnd', []);
	const stack = page.getByRole('group', { name: 'Your stack' });
	await expect(stack.locator('button')).toHaveCount(2);
	await page.getByRole('button', { name: 'Undo', exact: true }).tap();
	await expect(stack.locator('button')).toHaveCount(0);
	await tap(page, first, other);
}
