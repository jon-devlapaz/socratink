import assert from 'node:assert/strict';
import test from 'node:test';
import { findProblems } from './check-shape.mjs';

test('a corner must use a radius token, 50%, 0 or inherit', () => {
	assert.deepEqual(findProblems('a.css', '.a { border-radius: var(--radius-card); }\n.b { border-radius: 50%; }\n.c { border-radius: 0; }'), []);
	assert.deepEqual(findProblems('a.css', '.a { border-radius: var(--radius-card) var(--radius-card) 0 0; }'), []);
	assert.match(findProblems('a.css', '.a {\n\tborder-radius: 1rem;\n}')[0], /a\.css:2: border-radius 1rem/);
	assert.equal(findProblems('a.css', '.a { border-top-left-radius: 7px; }').length, 1);
	assert.equal(findProblems('a.css', '.a { border-radius: var(--other); }').length, 1);
});

test('a drawn shape keeps its own corners with a free-shape: comment', () => {
	assert.deepEqual(findProblems('a.css', '.stone {\n\t/* free-shape: a hand-drawn stone */\n\tborder-radius: 47% 53% / 56% 44%;\n}'), []);
});

test('teal marks only a due room and keyboard focus', () => {
	const ok = [
		'.k:focus-visible { outline: 2px solid var(--accent); }',
		'[data-due] .node { box-shadow: 0 0 0 4px var(--accent); }',
		'.skill-map-due { color: var(--accent); }',
		'::selection { background: color-mix(in srgb, var(--accent) 35%, transparent); }',
		'#list button[aria-current=\'true\'] { background: var(--accent); }',
		'textarea { caret-color: var(--accent); }',
		'@media (hover: hover) { .x:is(.a,\n.b):focus-visible { outline: 2px solid var(--accent); } }',
	];
	for (const css of ok) assert.deepEqual(findProblems('a.css', css), [], css);
	assert.match(findProblems('a.css', '[data-room=\'open\'] .node {\n\tborder: 2px solid var(--accent);\n}')[0], /a\.css:2: teal outside/);
	assert.equal(findProblems('a.css', '.here { color: var(--accent); }').length, 1);
	// A due selector in the list does not cover its neighbour: an open room must not ride along.
	assert.equal(findProblems('a.css', '.d[data-room=\'open\'] .kicker,\n.kicker[data-due] { color: var(--accent); }').length, 1);
	assert.equal(findProblems('a.css', '/* .x:focus-visible { } */ .here { color: var(--accent); }').length, 1);
});

test('a brand-accent: comment keeps a teal use that is neither due nor focus', () => {
	assert.deepEqual(findProblems('a.css', '.mark:hover {\n\t/* brand-accent: the brand dot */\n\tbackground: var(--accent);\n}'), []);
});

test('nothing gets a bar down one side', () => {
	assert.match(findProblems('a.css', '.mark {\n\tborder-inline-start: 2px solid var(--tutor-help);\n}')[0], /a\.css:2: a bar down one side/);
	assert.equal(findProblems('a.css', '.q { border-left: 2px solid var(--rule); }').length, 1);
	assert.equal(findProblems('a.css', '.q { border-right: 3px solid red; }').length, 1);
	assert.deepEqual(findProblems('a.css', '.row { border-left: 0; border-top: 1px solid var(--rule); }'), []);
	assert.equal(findProblems('a.css', '.q { border-left: 0.5px solid var(--ink); }').length, 1);
	assert.equal(findProblems('a.css', '.q { border-inline-start: .5px solid var(--ink); }').length, 1);
});

test('a drawn line such as a timeline keeps its side border with a side-line: comment', () => {
	assert.deepEqual(findProblems('a.css', '.rail::before {\n\t/* side-line: the path between rooms */\n\tborder-left: 1.5px solid var(--ink);\n}'), []);
});
