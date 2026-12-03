import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextCheckAt } from './check-schedule.ts';

const hour = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 3, 10);
const at = (hours: number) => new Date(start + hours * hour).toISOString();
const own = (hours: number) => ({ at: at(hours), result: 'correct' as const, aided: false });

describe('nextCheckAt', () => {
	it('has no date before the first answer', () => {
		assert.equal(nextCheckAt([]), undefined);
	});

	it('asks again a day after a first answer on your own', () => {
		assert.equal(nextCheckAt([own(0)]), at(24));
	});

	it('widens to a week, then a month, as spaced answers on your own hold', () => {
		assert.equal(nextCheckAt([own(0), own(24)]), at(24 + 7 * 24));
		assert.equal(nextCheckAt([own(0), own(24), own(24 + 7 * 24)]), at(24 + 7 * 24 + 30 * 24));
	});

	it('does not widen for a second right answer in the same sitting', () => {
		assert.equal(nextCheckAt([own(0), own(1)]), at(1 + 24));
	});

	it('goes back to a day after a miss, help, or help code saw', () => {
		const held = [own(0), own(24)];
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'wrong', aided: false }]), at(224));
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'partial', aided: false }]), at(224));
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'correct', aided: true }]), at(224));
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'correct', aided: false, seenHelp: true }]), at(224));
	});

	it('reads answers in time order whatever order they arrive in', () => {
		assert.equal(nextCheckAt([own(24), own(0)]), at(24 + 7 * 24));
	});
});
