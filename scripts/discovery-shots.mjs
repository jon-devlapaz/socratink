#!/usr/bin/env node
// Walks the discovery start as a learner and saves a screenshot of each step, light and dark, phone
// and desktop. Run against an app launched with the library on and the scripted model:
//   node .claude/skills/verify-socratink/control.mjs launch
//   node scripts/discovery-shots.mjs <folder>
// The scripted model grades by answer length, so this proves the page, the route and the map, not the grading.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { connect, waitForReply } from '../.claude/skills/verify-socratink/learner.mjs';

const folder = process.argv[2];
if (!folder) throw new Error('Name the folder for the screenshots.');
mkdirSync(folder, { recursive: true });
const answers = [
	'It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.',
	'5! is 5 times 4!, and 4! is the smaller problem.',
];

const session = await connect();
try {
	for (const colorScheme of ['light', 'dark']) {
		for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
			const learner = await session.newLearner({ viewport, colorScheme });
			const tab = await learner.newTab();
			let step = 0;
			const shot = async (name) => {
				await tab.mouse.move(0, 0);
				await tab.waitForTimeout(700);
				await tab.screenshot({ path: join(folder, `${colorScheme}-${viewport.width}-${String(step += 1).padStart(2, '0')}-${name}.png`) });
			};
			// A new learner lands on Begin; its "See all" opens the library cards.
			await tab.getByRole('button', { name: 'See all' }).click();
			await tab.getByRole('heading', { name: 'Pick one. Socratink asks, you answer.' }).waitFor();
			await shot('library');
			const next = tab.getByRole('button', { name: 'Next card' });
			if (await next.isVisible()) {
				// A phone deals the deck: one card on, then round to Recursion in front again.
				await next.click();
				await shot('library-another');
				for (let n = 0; n < 8 && !(await tab.locator('#discovery-topic-recursion').isVisible()); n += 1) { await next.click(); await tab.waitForTimeout(300); }
			}
			await tab.locator('#discovery-topic-recursion').click();
			await shot('preview');
			await tab.getByRole('button', { name: 'Find where I stand' }).click();
			const send = tab.getByRole('button', { name: 'Send answer' });
			assert.equal(await send.isDisabled(), true, 'Send waits for an answer');
			await shot('question-1');
			await tab.getByLabel('Your answer').fill(answers[0]);
			await shot('question-1-answer');
			await send.click();
			await tab.waitForTimeout(250);
			await tab.screenshot({ path: join(folder, `${colorScheme}-${viewport.width}-${String(step += 1).padStart(2, '0')}-fog-lifting.png`) });
			await tab.getByText(/factorial of 5/).waitFor();
			assert.equal(await tab.getByLabel('Your answer').inputValue(), '', 'the field clears between questions');
			await shot('question-2');
			await tab.getByLabel('Your answer').fill(answers[1]);
			await send.click();
			await tab.getByText(/What does f\(3\) print/).waitFor();
			await shot('question-3');
			await tab.getByRole('button', { name: 'I don’t know yet' }).click();
			await tab.getByRole('button', { name: /^Start with/ }).waitFor();
			assert.equal((await tab.getByRole('heading', { level: 1 }).innerText()).replaceAll('\u00a0', ' '), 'Base case looks solid. Recursive step is partly there.');
			await shot('result');
			const begin = await tab.getByRole('button', { name: /^Start with/ }).boundingBox();
			assert.ok(begin.y + begin.height <= viewport.height, `the Start with button is in view with no scrolling (${begin.y + begin.height}px of ${viewport.height}px)`);
			await tab.getByRole('radio', { name: /^Call stack/ }).check();
			await shot('result-other-room');
			await tab.getByRole('button', { name: 'Back' }).click();
			await tab.getByRole('button', { name: 'See where I stand' }).waitFor();
			await shot('back-keeps-answers');
			await tab.getByRole('button', { name: 'See where I stand' }).click();
			await tab.getByRole('radio', { name: /^Recursive step/ }).check();
			await tab.getByRole('button', { name: 'Start with Recursive step' }).click();
			const reply = await waitForReply(tab, { after: 'I want to start with "Recursive step" on my Recursion map.' });
			assert.ok(reply, 'the tutor answers the opener');
			await shot('begun');
			await tab.locator('#menu-trigger').click();
			await tab.locator('#map-trigger').click();
			await tab.locator('#skill-map-dialog .skill-map-graph').waitFor();
			assert.deepEqual(await tab.locator('#skill-map-dialog .skill-map-room[data-here] .skill-map-label').allInnerTexts(), ['Recursive step\nYou are here'],
				'the map says the learner is in the room they began, not the last placement room');
			await shot('map-page');
			assert.deepEqual(tab.errors, []);
			await learner.context.close();
		}
	}
	console.log(`PASS discovery shots saved to ${folder}`);
} finally {
	await session.close();
}
