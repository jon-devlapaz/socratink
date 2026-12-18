// A scripted reply streams in well under a second, so a journey that waits for its streamed words without holding the
// model first can miss them and time out (composer-rest, three CI failures 12-16..18). learner.mjs's holdStream is the
// one place that waits for that state, and it always holds first.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const dir = new URL('./journeys/', import.meta.url);

test('no journey waits for a streaming reply except through holdStream', () => {
	const raw = readdirSync(dir).filter((name) => name.endsWith('.mjs'))
		.filter((name) => /\.turn\.pending\s+\.turn-markdown/.test(readFileSync(new URL(name, dir), 'utf8')));
	assert.deepEqual(raw, [], `use holdStream from learner.mjs instead of waiting on '.turn.pending .turn-markdown' in: ${raw.join(', ')}`);
});
