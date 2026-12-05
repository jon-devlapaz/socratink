import assert from 'node:assert/strict';
import test from 'node:test';
import { roomSureness, showRoomSureness } from '../src/ui/room-sureness.ts';

const view = (rooms) => ({ goal: 'g', targetLevel: 4, clearedCount: 0, rooms, doors: [], otherBranches: [] });
const room = (id, here, sureness) => ({ id, goal: false, state: 'open', here, visited: true, helped: false, sureness });

test('no map, or no room yet, gives no tint', () => {
	assert.equal(roomSureness(undefined), undefined);
	assert.equal(roomSureness(view([room('a', false, 0.5)])), undefined);
});

test('the tint follows the room the learner is working on', () => {
	assert.equal(roomSureness(view([room('a', false, 1), room('b', true, 0.25)])), 0.25);
});

test('the sureness is set on the root, and removed with no room', () => {
	const set = new Map();
	const root = { style: { setProperty: (k, v) => set.set(k, v), removeProperty: (k) => set.delete(k) } };
	showRoomSureness(root, 0.75);
	assert.equal(set.get('--room-sure'), '0.75');
	showRoomSureness(root, undefined);
	assert.equal(set.has('--room-sure'), false);
});
