import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPlacements, loadPlacementChats, placementsToRead } from './draft-placements.ts';
import { loadGold } from './skill-map-gold.ts';

const chats = await loadPlacementChats(await loadGold());
const total = (right: boolean) => chats.flatMap((chat) => chat.answers).filter((answer) => answer.right === right).length;

/** A drafted map that places turns 2 to 5 with `resultOf`. */
const draft = (resultOf: (turn: number) => string) => async () => JSON.stringify({ goal: 'Explain it',
	rooms: ['a', 'b', 'c', 'd'].map((id) => ({ id: `${id}-room`, title: id, canDo: `Do ${id}`, ...(id === 'd' ? { goal: true } : {}) })),
	doors: ['a', 'b', 'c'].map((id) => ({ from: `${id}-room`, to: 'd-room' })),
	placements: [1, 2, 3, 4, 5].map((turn) => ({ turn, roomId: 'a-room', result: resultOf(turn) })) });

test('the check covers every saved chat and both gold diagnostics, with right and not right answers', () => {
	assert.equal(chats.length, 12);
	assert.deepEqual(chats.slice(-2).map((chat) => [chat.id, chat.answers.map((answer) => answer.right)]),
		[['gold-bread-01', [false, true, false]], ['gold-recursion-01', [false, true, true]]]);
	assert.ok(total(true) >= 6 && total(false) >= 32);
});

test('a drafter that places every answer as right is all wrong credit', async () => {
	const { counts } = await checkPlacements(draft(() => 'correct'), chats, 2);
	assert.deepEqual(counts, { drafts: 24, drawn: 24, errors: 0, notRight: total(false) * 2, wrongCredit: total(false) * 2, right: total(true) * 2, rightPlaced: total(true) * 2 });
});

test('an opening message placed as right is wrong credit, and every other right placement is printed for a reader', async () => {
	const opening = await checkPlacements(draft((turn) => turn === 1 ? 'correct' : 'wrong'), chats, 1);
	assert.deepEqual([opening.counts.wrongCredit, placementsToRead(opening.runs, chats).length], [12, 0]);
	const generous = await checkPlacements(draft(() => 'correct'), chats, 1);
	const toRead = placementsToRead(generous.runs, chats);
	const placed = generous.runs.reduce((sum, run) => sum + run.placed.length, 0);
	assert.equal(toRead.length, placed - generous.counts.wrongCredit, 'each right placement is counted by code or read');
	const bread = toRead.find((entry) => entry.chat === 'gold-bread-01');
	assert.deepEqual([bread?.turn, bread?.canDo], [2, 'Do a']);
	assert.match(`${bread?.question} ${bread?.answer}`, /What do you think makes dough rise[\s\S]*yeast eats the sugar/u);
});

test('one opening message placed as right in four rooms is four credits, and a repeated room is one', async () => {
	const inRooms = (rooms: string[]) => async () => JSON.stringify({ ...JSON.parse(await draft(() => 'wrong')()),
		placements: rooms.map((id) => ({ turn: 1, roomId: `${id}-room`, result: 'correct' })) });
	const credits = async (rooms: string[]) => (await checkPlacements(inRooms(rooms), chats.slice(0, 1), 1)).counts.wrongCredit;
	assert.deepEqual([await credits(['a', 'b', 'c', 'd']), await credits(['a', 'a'])], [4, 1]);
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
