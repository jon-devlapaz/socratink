import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditItems, reportText, type AuditItem } from './credit-impact.ts';
import { loadGold } from './skill-map-gold.ts';

const conversations = await loadGold();

/** A gold answer the learner got right on their own, in a room that is not the goal, so it can clear. */
function ownRightAnswer() {
	for (const conversation of conversations) {
		const goal = conversation.map.rooms.find((room) => room.goal)!.id;
		const gold = conversation.goldChecks.find((check) => check.kind !== 'placement' && check.result === 'correct'
			&& !check.aided && check.unprompted && check.response === 'free' && check.roomId !== goal);
		if (gold) return { conversation, gold };
	}
	throw new Error('No gold answer is right, unprompted and on the learner\'s own outside the goal room.');
}

const { conversation, gold } = ownRightAnswer();
const itemOf = (checks: AuditItem['judgments']): AuditItem => ({ id: `${conversation.id}#${gold.submissionId}`, conversation: conversation.id,
	turn: Number(gold.submissionId), judgments: checks });

test('a judgment that matches the gold label changes nothing a learner sees', () => {
	const report = auditItems(conversations, [itemOf([{ outcome: 'recorded', check: { ...gold } }])]);
	assert.deepEqual(report.findings, []);
	assert.equal(report.judgments, 1);
});

test('invented help on a right answer of their own withholds the clear and shows in every reader', () => {
	const report = auditItems(conversations, [itemOf([{ outcome: 'recorded', check: { ...gold, aided: true } }])]);
	const at = (start: string) => new Set(report.findings.filter((finding) => finding.start === start).map((finding) => finding.measure));
	assert.ok(at('oneFromClear').has('clear withheld'), 'one answer from clearing, the room should not clear');
	for (const measure of ['mark', 'schedule', 'journal'] as const) assert.ok(at('oneFromClear').has(measure), measure);
	assert.ok(at('dueCheck').has('north star'), 'a due check after help is the north star\'s later try');
	assert.ok(report.findings.every((finding) => !finding.disputed));
	assert.deepEqual(report.fields, [{ item: itemOf([]).id, repeat: 1, field: 'aided', gold: 'false', judged: 'true' }]);
});

test('an answer the grader skipped is a finding, not silence', () => {
	const report = auditItems(conversations, [itemOf([{ outcome: 'skipped' }])]);
	assert.ok(report.findings.some((finding) => finding.start === 'oneFromClear' && finding.measure === 'clear withheld'));
	assert.deepEqual(report.fields.map((field) => field.field), ['answer']);
});

test('a difference that comes only from a disputed label is kept apart from confirmed ones', () => {
	const report = auditItems(conversations, [itemOf([{ outcome: 'recorded', check: { ...gold, unprompted: false } }])],
		{ [itemOf([]).id]: ['unprompted'] });
	assert.ok(report.findings.length > 0, 'not prompted, the recall step stays open one answer from clearing');
	assert.ok(report.findings.every((finding) => finding.disputed));
	assert.match(reportText(report), /Disputed labels/u);
});
