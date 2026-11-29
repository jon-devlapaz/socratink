import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { expect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { steeringMessages } from '../src/config/chat-message.ts';
import { randomId } from '../src/ui/client/random-id.ts';
import { browserAt, buildUI, durableFixture, inDirectory, openApp, staticApp } from './grouping-test-support.mjs';

test('a learner can ask for a True / False board in a lesson and keep a False-only draft after refreshing', { timeout: 90_000 }, async t => {
	const dir = await inDirectory(t);
	const dist = join(dir, 'site');
	buildUI('build:ui', dist);
	const board = {
		prompt: 'Which claims about days are true?', trueFalse: true,
		choices: [{ value: 'eight', label: 'A week has eight days.' }, { value: 'seven', label: 'A week has seven days.' }],
	};
	const followUp = 'How many days would pass in two full weeks?';
	const durable = await durableFixture(t, dir, {
		card: text => text.includes(steeringMessages['true-false']) ? board : { prompt: 'Where shall we start?', choices: ['Days', 'Weeks'] },
		respond: () => followUp,
	});
	const app = new Hono();
	const userId = randomId();
	app.all(appConfig.sessionPath, c => c.json({ kind: 'guest', userId, aliases: [] }));
	durable.mount(app);
	app.route('/', staticApp(dist));
	const origin = await openApp(t, app);
	const { page, context } = await browserAt(t, origin, dir);
	try {
		await page.goto(origin);
		await page.locator('textarea').fill('Can we work on weeks and days?');
		await page.getByRole('button', { name: 'Send message', exact: true }).tap();
		await page.getByRole('button', { name: 'More options' }).tap();
		await page.getByRole('menuitem', { name: 'True / False', exact: true }).tap();
		await expect(page.getByText(board.prompt, { exact: true })).toBeVisible();
		const active = page.locator('[data-active-claim]');
		const first = await active.getAttribute('data-active-claim');
		await page.getByRole('button', { name: 'False', exact: true }).tap();
		await page.reload();
		await expect(page.getByRole('group', { name: 'False', exact: true }).getByRole('button', {
			name: board.choices.find(c => c.value === first).label,
		})).toBeVisible();
		const submit = page.getByRole('button', { name: 'Submit', exact: true });
		await submit.tap();
		await expect(page.getByText('Place each claim under True or False.', { exact: true })).toBeVisible();
		const second = await active.getAttribute('data-active-claim');
		await page.getByRole('button', { name: 'True', exact: true }).tap();
		const posted = page.waitForRequest(request => request.method() === 'POST' &&
			request.url().includes(appConfig.chatAgentPath) && Boolean(request.postDataJSON()?.cardAnswer));
		await submit.tap();
		const sent = (await posted).postDataJSON().cardAnswer;
		assert.deepEqual(sent.values, [second]);
		assert.deepEqual(sent.falseValues, [first]);
		await expect(page.getByText(followUp, { exact: true })).toBeVisible();
		await page.reload();
		await expect(page.getByText(followUp, { exact: true })).toBeVisible();
		for (const [label, id] of [['True', second], ['False', first]]) {
			await expect(page.getByRole('group', { name: label, exact: true }).getByText(board.choices.find(c => c.value === id).label, { exact: true })).toBeVisible();
		}
	} finally { await context.close(); }
});
