import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyGroups } from '../src/ui/history.tsx';

// History is a sheet over the conversation (Jon, 2027-01-01: "Sheet"), its rows grouped by day. Failure cases: a chat from
// earlier today lands under Yesterday or Earlier; one from late last night lands under Today; the order within a group
// changes; an empty group shows.
const at = (y, m, d, h, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const now = new Date(2027, 0, 1, 22, 30);

test('rows fall under Today, Yesterday and Earlier by the local day, newest first, with no empty group', () => {
	const entries = [
		{ id: 'a', title: 'Stripe webhooks', updatedAt: at(2027, 1, 1, 22, 12) },
		{ id: 'b', title: 'Database indexes', updatedAt: at(2027, 1, 1, 0, 5) },
		{ id: 'c', title: 'OAuth', updatedAt: at(2026, 12, 31, 23, 59) },
		{ id: 'd', title: 'Rate limits', updatedAt: at(2026, 12, 30, 9) },
		{ id: 'e', title: 'DNS', updatedAt: at(2025, 12, 30, 9) },
	];
	assert.deepEqual(historyGroups(entries, now).map(({ label, entries }) => [label, entries.map((entry) => entry.id)]),
		[['Today', ['a', 'b']], ['Yesterday', ['c']], ['Earlier', ['d', 'e']]]);
	assert.deepEqual(historyGroups(entries.slice(3), now).map(({ label }) => label), ['Earlier']);
	assert.deepEqual(historyGroups([], now), []);
});
