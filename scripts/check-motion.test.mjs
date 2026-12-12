import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findProblems } from './check-motion.mjs';

const reduce = '@media (prefers-reduced-motion: reduce) { .a { animation: none; } }';

describe('check-motion', () => {
	it('accepts motion at or under 300ms and reads a delay as a delay', () => {
		const css = `.a { transition: opacity 300ms var(--ease-out) 60ms, scale 200ms linear(0, 0.5, 1); }
.b { animation: wait 0s 3s forwards; }
.c { transition-duration: 300ms, 240ms; }
@keyframes wait { to { visibility: visible; } }
${reduce}`;
		assert.deepEqual(findProblems('a.css', css), []);
	});

	it('names a transition, an animation and a duration list over 300ms', () => {
		const css = `.a {
	transition:
		transform 380ms cubic-bezier(0.3, 1.25, 0.4, 1),
		width 380ms ease;
}
.b { animation: pop 500ms var(--spring-pop) both; }
.c { transition-duration: 320ms, 240ms; }
@keyframes pop { from { scale: 0.5; } }
${reduce}`;
		assert.deepEqual(findProblems('a.css', css), [
			'a.css:2: transition runs 380ms; limit 300ms',
			'a.css:6: animation runs 500ms; limit 300ms',
			'a.css:7: transition-duration runs 320ms; limit 300ms',
		]);
	});

	it('names an endless loop, and lets a loop or long motion stay when a long-motion comment says why', () => {
		const css = `.a { animation: blink 200ms infinite; }
/* long-motion: the pulse shows the microphone is listening */
.b { animation: pulse 1.2s ease-out infinite; }
.c { animation: pulse 1.2s infinite; } /* long-motion: same pulse */
@keyframes blink { 50% { opacity: 0; } }
@keyframes pulse { 50% { scale: 1.1; } }
${reduce}`;
		assert.deepEqual(findProblems('a.css', css), ['a.css:1: animation loops forever']);
	});

	it('asks a stylesheet that moves things for a Reduce Motion rule, but not one that only fades a color', () => {
		assert.deepEqual(findProblems('moves.css', '.a { transition: transform 200ms ease; }'), ['moves.css: moves things with no prefers-reduced-motion rule']);
		assert.deepEqual(findProblems('keyframes.css', '@keyframes in { from { opacity: 0; } }'), ['keyframes.css: moves things with no prefers-reduced-motion rule']);
		assert.deepEqual(findProblems('color.css', '.a { transition: background-color 120ms ease; }'), []);
	});
});
