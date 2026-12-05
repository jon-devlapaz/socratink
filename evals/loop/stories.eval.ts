import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decide } from '../../src/learning/decide.ts';
import { beats } from './stories.ts';

// The story evals (pnpm eval:loop): each beat is one move a good tutor makes. Red until code owns that move.
// Named .eval.ts so red beats stay out of pnpm check. Rename to .test.ts once every beat passes.
describe('learning loop story', () => {
	for (const beat of beats) {
		it(`${beat.id}: ${beat.story}`, () => {
			assert.deepEqual(decide(beat.state), beat.expect);
		});
	}
});
