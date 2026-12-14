import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextCheckAt } from './check-schedule.ts';

const hour = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 3, 10);
const at = (hours: number) => new Date(start + hours * hour).toISOString();
const own = (hours: number) => ({ at: at(hours), result: 'correct' as const, aided: false, kind: 'explain' as const, response: 'free' as const });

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
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'wrong', aided: false, kind: 'explain' as const, response: 'free' as const }]), at(224));
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'partial', aided: false, kind: 'explain' as const, response: 'free' as const }]), at(224));
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'correct', aided: true, kind: 'explain' as const, response: 'free' as const }]), at(224));
		assert.equal(nextCheckAt([...held, { at: at(200), result: 'correct', aided: false, seenHelp: true, kind: 'explain' as const, response: 'free' as const }]), at(224));
	});

	// Failure case (repetition ladder fault A): a day-1 climb to a week was lost to a helped answer 5 minutes later.
	it('keeps a rung earned in a sitting when a later answer that sitting got help', () => {
		const helpedSoonAfter = { at: at(24 + 1 / 12), result: 'correct' as const, aided: false, seenHelp: true, kind: 'explain' as const, response: 'free' as const };
		assert.equal(nextCheckAt([own(0), own(24), helpedSoonAfter]), at(24 + 1 / 12 + 7 * 24));
	});

	// Failure case (fault B): a placement answer and a bare card pick each climbed a rung.
	it('lets placement answers and bare card picks set the date but not climb or reset', () => {
		const placement = { ...own(0), kind: 'placement' as const };
		assert.equal(nextCheckAt([placement, own(24)]), at(24 + 24), 'the first own answer is rung 1, a day');
		const pick = { at: at(48), result: 'correct' as const, aided: false, kind: 'explain' as const, response: 'card' as const };
		assert.equal(nextCheckAt([own(0), pick]), at(48 + 24));
		const wrongPick = { ...pick, result: 'wrong' as const };
		assert.equal(nextCheckAt([own(0), own(24), wrongPick]), at(48 + 7 * 24), 'a missed card pick does not reset');
		assert.equal(nextCheckAt([own(0), { ...pick, reasoned: true }]), at(48 + 7 * 24), 'a reasoned card pick is a rep');
	});

	// Failure case (engine audit, 2026-12-14): a library room the learner missed at placement and never began came up
	// on Home a day later as "ready to check", and opened on that check with its lesson skipped.
	it('has no date for a room the learner was only placed in: a spaced check comes back to what they studied', () => {
		const placement = { ...own(0), kind: 'placement' as const, result: 'wrong' as const };
		assert.equal(nextCheckAt([placement]), undefined);
		assert.equal(nextCheckAt([placement, { ...placement, at: at(1) }]), undefined);
		assert.equal(nextCheckAt([placement, own(2)]), at(2 + 24), 'the first studied answer sets the date');
	});

	it('reads answers in time order whatever order they arrive in', () => {
		assert.equal(nextCheckAt([own(24), own(0)]), at(24 + 7 * 24));
	});
});
