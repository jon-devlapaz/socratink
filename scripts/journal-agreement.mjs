import assert from 'node:assert/strict';
import { sameWords } from '../src/learning/learner-text.ts';

export const id = 'learner-engine:one';
export const owners = ['learner-engine'];

/** The journal and the grade agree on every answer of `conversation` (structural fix B, Astra 2026-12-21). Expected answers come
 * from the stored steps, not from either reader: each completed message that answered a written question (a room's opening, a
 * room-next's open question, a later check) must have a check whose item is that authored question, and a card on the same
 * question. A card that shows help sits on a helped check, and a practice answer has a card and no check. `ungraded` names
 * answers a test leaves without a grade on purpose (a grader that failed). */
export async function agree(store, engine, home, conversation = id, { ungraded = [] } = {}) {
	const { Hono } = await import('hono');
	const { mountJournalRoute } = await import('../src/server/journal-route.ts');
	const { curatedAtHome } = await import('../src/learning/curated-maps.ts');
	const { helpedFor } = await import('../src/learning/help.ts');
	const { noAttempt, writtenDue } = await import('../src/learning/step.ts');
	const app = new Hono();
	mountJournalRoute(app, store, engine);
	const { journal } = await (await app.request(`/${encodeURIComponent(home)}/journal`)).json();
	const cards = [...journal.rooms.flatMap((room) => room.entries), ...journal.other].map((entry) => entry.card)
		.filter((card) => card?.source?.conversationId === conversation);
	const checks = (await store.checks(conversation, owners)).filter((check) => check.kind !== 'placement');
	const authored = curatedAtHome(home).checks;
	const { submissions } = await engine.snapshot(conversation);
	const sent = (check) => submissions.find((entry) => entry.id === check.submissionId)?.text;
	const cardOf = (submissionId) => cards.find((card) => card.source.submissionId === submissionId);
	for (const { id: submissionId, text, outcome, step } of submissions) {
		const question = step?.kind === 'room-start' ? step.question : step?.kind === 'room-next' && !step.seeIt && !step.noAttempt ? step.open.question
			: writtenDue(step)?.question;
		if (!question || outcome !== 'completed' || noAttempt({ text }) || ungraded.includes(submissionId)) continue;
		const card = cardOf(submissionId);
		assert.equal(card?.question, question, 'an answer to a written question has a card on that question');
		if (card.practice) continue;
		const check = checks.find((each) => each.submissionId === submissionId);
		assert.ok(check, 'an answer to a written question is graded');
		assert.equal(authored.get(check.roomId)?.[check.item]?.prompt, question, 'the check names the question the screen showed');
	}
	for (const card of cards) {
		const check = checks.find((each) => each.submissionId === card.source.submissionId);
		if (card.practice) { assert.equal(check, undefined, 'a practice answer stores no check'); continue; }
		if (check?.item !== undefined && check.item >= 0) assert.equal(card.question, authored.get(check.roomId)[check.item].prompt, 'the card shows the question the check graded');
		if (card.helpShown && check) assert.equal(helpedFor('roomCredit', check), true, 'help the card shows is help on the check');
	}
	for (const check of checks.filter((each) => each.item !== undefined && each.item >= 0)) {
		// Words sent again after a reply that failed are one entry, on the last send, and it shows the mark.
		assert.ok(cardOf(check.submissionId) ?? journal.rooms.some((room) => room.entries.some((entry) => entry.card && entry.note && sameWords(entry.words, sent(check)))), 'every graded written answer has a card');
	}
	return { cards, checks };
}
