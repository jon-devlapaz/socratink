import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextCheckAt } from './check-schedule.ts';
import { ladder, roomRungs } from './rungs.ts';
import type { Check } from './skill-map.ts';

const hour = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 3, 10);
const at = (hours: number) => new Date(start + hours * hour).toISOString();
const answer = (hours: number, fields: Partial<Check> = {}) => ({ at: at(hours), result: 'correct' as const, aided: false,
	kind: 'explain' as const, response: 'free' as const, ...fields });
const gapDays = (answers: ReturnType<typeof answer>[]) => (Date.parse(nextCheckAt(answers)!) - Date.parse(answers.at(-1)!.at)) / (24 * hour);

describe('roomRungs', () => {
	it('counts the same rung check-schedule.ts climbs, under either rule here', () => {
		const answers = [answer(0, { aided: true }), answer(1), answer(25), answer(25 + 7 * 24)];
		assert.equal(roomRungs(answers, 'now').rung, 3);
		assert.equal(roomRungs(answers, 'fair').rung, 3);
		assert.equal(gapDays(answers), 30, 'rung 3 is the month gap');
	});

	it('shows a rung lost in the same sitting it was earned, which the fair rule keeps', () => {
		// Right on day 0 and day 1 (a week gap), then one answer after a long tutor reply five minutes later.
		const answers = [answer(0), answer(24), answer(24.1, { seenHelp: true })];
		assert.equal(gapDays(answers), 7, 'the schedule keeps the week, as the fair rule does');
		assert.deepEqual(roomRungs(answers, 'now'), { rung: 0, top: 2, climbs: 2, resets: 1, resetsAfterClimb: 1 });
		assert.deepEqual(roomRungs(answers, 'fair'), { rung: 2, top: 2, climbs: 2, resets: 0, resetsAfterClimb: 0 });
	});

	it('climbs on a placement answer or a bare card pick only under the old rule', () => {
		for (const first of [answer(0, { kind: 'placement' }), answer(0, { response: 'card' })]) {
			const answers = [first, answer(24)];
			assert.equal(gapDays(answers), 1, 'the schedule gives a day, as the fair rule does');
			assert.equal(roomRungs(answers, 'now').rung, 2);
			assert.equal(roomRungs(answers, 'fair').rung, 1);
		}
		assert.equal(roomRungs([answer(0, { response: 'card', reasoned: true }), answer(24)], 'fair').rung, 2, 'a reasoned card pick is a rep');
	});

	it('still resets on a missed rep and still climbs after help earlier in the sitting', () => {
		const answers = [answer(0), answer(24, { result: 'wrong' }), answer(24.5, { aided: true }), answer(25)];
		assert.deepEqual(roomRungs(answers, 'fair'), { rung: 1, top: 1, climbs: 2, resets: 1, resetsAfterClimb: 0 });
	});
});

describe('ladder', () => {
	const check = (roomId: string, hours: number, fields: Partial<Check> = {}): Check => ({ roomId, unprompted: false, early: false,
		submissionId: String(hours), callId: 'c', turn: hours, ...answer(hours, fields) });

	it('counts only rooms that got help, by the highest rung each reached', () => {
		const checks = [
			check('moon', 0, { aided: true }), check('moon', 1), check('moon', 25), check('moon', 25.1, { seenHelp: true }),
			check('tide', 0),
		];
		assert.deepEqual(ladder(checks, 'now'), { rooms: 1, day: 1, week: 1, month: 0, climbs: 2, resets: 1, resetsAfterClimb: 1 });
		assert.deepEqual(ladder(checks, 'fair'), { rooms: 1, day: 1, week: 1, month: 0, climbs: 2, resets: 0, resetsAfterClimb: 0 });
	});
});
