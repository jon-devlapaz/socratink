import assert from 'node:assert/strict';
import test from 'node:test';
import { inkMarks, inkSegments } from '../src/ui/ink-marks.ts';

const said = (learner, ranges) => ranges.map(({ start, end }) => learner.slice(start, end));

test('marks the words the tutor quotes back from the answer', () => {
	const learner = 'It depends on whether the lie makes people better off overall, not just one person.';
	const tutor = 'You\'ve got both parts: "whether the lie makes people better off" is the test a utilitarian uses.';
	assert.deepEqual(said(learner, inkMarks(learner, tutor)), ['whether the lie makes people better off']);
});

test('reads curly quotes and ignores case and spacing differences', () => {
	const learner = 'Plants make sugar  from light\nand water.';
	const tutor = 'Right, you said “make sugar from light”. Where does the carbon come from?';
	assert.deepEqual(said(learner, inkMarks(learner, tutor)), ['make sugar  from light']);
});

test('marks nothing the learner did not write', () => {
	const learner = 'Heat moves from hot to cold.';
	const tutor = 'The second law says "entropy never decreases" in a closed system.';
	assert.deepEqual(inkMarks(learner, tutor), []);
});

test('skips short quotes that would mark a stray word', () => {
	const learner = 'It is the cell that makes energy.';
	const tutor = 'You wrote "the cell". Which part of the cell?';
	assert.deepEqual(inkMarks(learner, tutor), []);
});

test('keeps marks in order and never overlaps them', () => {
	const learner = 'Supply goes down and prices go up because buyers compete.';
	const tutor = '"buyers compete" is the reason, and "prices go up" is the result. "Supply goes down and prices go up" ties them.';
	assert.deepEqual(said(learner, inkMarks(learner, tutor)), ['Supply goes down and prices go up', 'buyers compete']);
});

test('splits the answer into plain and marked parts that rebuild it', () => {
	const learner = 'Prices go up because buyers compete.';
	const start = learner.indexOf('buyers compete');
	const parts = inkSegments(learner, [{ start, end: start + 'buyers compete'.length }]);
	assert.equal(parts.map((part) => part.text).join(''), learner);
	assert.deepEqual(parts.filter((part) => part.marked).map((part) => part.text), ['buyers compete']);
});
