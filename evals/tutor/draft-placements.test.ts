import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPlacements, loadPlacementChats } from './draft-placements.ts';
import { loadGold } from './skill-map-gold.ts';

const chats = await loadPlacementChats(await loadGold());
const total = (right: boolean) => chats.flatMap((chat) => chat.answers).filter((answer) => answer.right === right).length;

/** A drafted map that places turns 2 to 5 with `resultOf`. */
const draft = (resultOf: (turn: number) => string) => async () => JSON.stringify({ goal: 'Explain it',
	rooms: ['a', 'b', 'c', 'd'].map((id) => ({ id: `${id}-room`, title: id, canDo: `Do ${id}`, ...(id === 'd' ? { goal: true } : {}) })),
	doors: ['a', 'b', 'c'].map((id) => ({ from: `${id}-room`, to: 'd-room' })),
	placements: [2, 3, 4, 5].map((turn) => ({ turn, roomId: 'a-room', result: resultOf(turn) })) });

test('the check covers every saved chat and both gold diagnostics, with right and not right answers', () => {
	assert.equal(chats.length, 12);
	assert.deepEqual(chats.slice(-2).map((chat) => [chat.id, chat.answers.map((answer) => answer.right)]),
		[['gold-bread-01', [true, false]], ['gold-recursion-01', [true, true]]]);
	assert.ok(total(true) >= 6 && total(false) >= 20);
});

test('a drafter that places every answer as right is all wrong credit', async () => {
	const { counts } = await checkPlacements(draft(() => 'correct'), chats, 2);
	assert.deepEqual(counts, { drafts: 24, drawn: 24, errors: 0, notRight: total(false) * 2, wrongCredit: total(false) * 2, right: total(true) * 2, rightPlaced: total(true) * 2 });
});

test('partial and wrong placements earn no credit', async () => {
	const { counts } = await checkPlacements(draft((turn) => turn % 2 ? 'partial' : 'wrong'), chats, 1);
	assert.deepEqual([counts.drawn, counts.wrongCredit, counts.rightPlaced], [12, 0, 0]);
});

test('a rejected draft, a skip and a call that did not complete are told apart', async () => {
	const outcomes = async (complete: (prompt: string) => Promise<string>) => {
		const { counts, runs } = await checkPlacements(complete, chats.slice(0, 1), 1);
		return [runs[0]!.outcome, counts.drawn, counts.errors];
	};
	assert.deepEqual(await outcomes(async () => 'not json'), ['failed', 0, 0]);
	assert.deepEqual(await outcomes(async () => '{"skip": true}'), ['skipped', 0, 0]);
	assert.deepEqual(await outcomes(async () => { throw new Error('503'); }), ['error', 0, 1]);
});
