import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sawHelp, statementWords } from './seen-help.ts';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('sawHelp', () => {
	it('counts statement words only: questions, fenced blocks, inline code and quotes are left out', () => {
		assert.equal(statementWords('The axis tilts. Why does that matter?'), 3);
		assert.equal(statementWords('One two.\n\n```text\nmap  3/5\nmore words here\n```\n> quoted words here\nUse `code here` now.'), 4);
	});

	it('a long explanation before the question is help even unmarked; a short question is not', () => {
		assert.equal(sawHelp({ text: `${words(60)}. What changes in winter?`, revealed: false }), true);
		assert.equal(sawHelp({ text: `${words(59)}. What changes in winter?`, revealed: false }), false);
		assert.equal(sawHelp({ text: `${words(200)}?`, revealed: false }), false, 'a long question explains nothing');
	});

	it('a reply the tutor marked as a reveal is help whatever its length', () => {
		assert.equal(sawHelp({ text: 'Think about the angle. Which spot is brighter?', revealed: true }), true);
	});
});

describe('sawHelp after a right answer', () => {
	const confirmation = `Yes. ${words(70)}.`;

	it('a long confirmation of a right answer is not help: its opening paragraph is left out', () => {
		assert.equal(sawHelp({ text: `${confirmation}\n\nWhat changes in winter?`, revealed: false, afterRight: true }), false);
		assert.equal(sawHelp({ text: `${confirmation}\n\nWhat changes in winter?`, revealed: false }), true, 'after a miss the opening is a correction, which is help');
	});

	it('a lesson after the confirmation is still help, and so is a reply of one paragraph', () => {
		assert.equal(sawHelp({ text: `Yes.\n\n${words(60)}.\n\nWhat changes in winter?`, revealed: false, afterRight: true }), true);
		assert.equal(sawHelp({ text: `${confirmation} What changes in winter?`, revealed: false, afterRight: true }), true);
	});
});
