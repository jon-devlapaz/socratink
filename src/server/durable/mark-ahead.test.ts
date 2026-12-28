import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marksAhead } from './mark-ahead.ts';

// Failure case: a reply that already waited its whole limit waits it again on a tool round, and is then told a mark its first words were not.
test('one turn waits for its mark once: after a late mark, a later request gets none at once', async () => {
	const ahead = marksAhead(40);
	let finish = (_: undefined) => {};
	const make = () => new Promise<undefined>((resolve) => { finish = resolve; });
	assert.equal(await ahead.markFor('a', make), undefined);
	const started = Date.now();
	assert.equal(await ahead.markFor('a', make), undefined);
	assert.ok(Date.now() - started < 30, 'no second wait');
	assert.equal(ahead.get('a')?.ahead?.status, 'late');
	finish(undefined);
});

test('a mark is kept until it is dropped, and a failed call says so', async () => {
	const ahead = marksAhead(1_000);
	assert.equal(await ahead.markFor('b', () => Promise.reject(new Error('down'))), undefined);
	assert.equal(ahead.get('b')?.ahead?.status, 'failed');
	ahead.drop('b');
	assert.equal(ahead.get('b'), undefined);
});
