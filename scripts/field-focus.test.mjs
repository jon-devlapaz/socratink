import { test } from 'node:test';
import { questionnaireFromPresentQuestion } from '../src/questionnaire.ts';
import { openApp, openTopic, showsFocus } from './home-browser.mjs';

// A field a learner types in shows that it has focus: a 2px ink line around it, ink because a tap focuses it too
// (DESIGN-SYSTEM.md, Accessibility). Failure cases: the focused edge is fainter than the resting one, or the caret is
// the only sign (PR 661 review). The feedback form needs a build with its token, so menu-orbs.test.mjs checks it.

test('the field for pasted words shows focus', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await page.locator('.tray-open').click();
	await page.getByRole('button', { name: 'Paste words' }).click();
	await showsFocus(page, page.locator('.tray-words'), 'pasted words');
});

test('the field that asks where a topic will be used shows focus', async (t) => {
	const { page } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	await showsFocus(page, page.locator('#discovery-use'), 'topic use');
});

test('the reason field under a question shows focus', async (t) => {
	const { page } = await openApp(t);
	const definition = questionnaireFromPresentQuestion({ prompt: 'What drives the tides?', choices: ['The Moon', 'Wind'], reasoning: true });
	await page.route('**/api/agents/chat/*', (route) => route.fulfill({ json: {
		v: 1, conversationId: 'tides', settlements: [{ submissionId: 'q', outcome: 'completed' }],
		messages: [
			{ role: 'user', display: 'visible', submissionId: 'q', parts: [{ type: 'text', text: 'Why do tides happen?' }] },
			{ role: 'assistant', display: 'visible', submissionId: 'q', parts: [{ type: 'data-questionnaire', data: definition }] },
		],
	} }));
	await page.reload();
	await showsFocus(page, page.locator('.questionnaire-freeform-label textarea'), 'reason');
});
