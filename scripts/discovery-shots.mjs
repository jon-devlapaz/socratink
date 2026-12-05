#!/usr/bin/env node
// Walks the discovery start as a learner and saves a screenshot of each step, light and dark, phone
// and desktop. Run against an app launched with the library on and the scripted model:
//   SOCRATINK_SKILL_MAP=1 SOCRATINK_CURATED_MAPS=1 node .claude/skills/verify-socratink/control.mjs launch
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
			await tab.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
			await shot('library');
			await tab.getByRole('button', { name: /How can a function solve a problem/ }).click();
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
			await tab.getByRole('button', { name: /^Begin with/ }).waitFor();
			assert.equal((await tab.getByRole('heading', { level: 1 }).innerText()).replaceAll('\u00a0', ' '), 'You have Base case. Recursive step is half there.');
			await shot('result');
			await tab.getByRole('button', { name: /^Call stack/ }).click();
			await shot('result-other-room');
			await tab.getByRole('button', { name: /^Recursive step/ }).click();
			await tab.getByRole('button', { name: 'Begin with Recursive step' }).click();
			const reply = await waitForReply(tab, { after: 'I want to start with "Recursive step" on my Recursion map.' });
			assert.ok(reply, 'the tutor answers the opener');
			await shot('begun');
			await tab.locator('#menu-trigger').click();
			await tab.locator('#map-trigger').click();
			await tab.locator('#skill-map-dialog .skill-map-graph').waitFor();
			await shot('map-page');
			assert.deepEqual(tab.errors, []);
			await learner.context.close();
		}
	}
	console.log(`PASS discovery shots saved to ${folder}`);
} finally {
	await session.close();
}
