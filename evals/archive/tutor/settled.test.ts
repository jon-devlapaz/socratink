import assert from 'node:assert/strict';
import test from 'node:test';
import type { Engine, Snapshot } from '../../../src/server/durable/contract.ts';
import { settled } from '../../tutor/run.ts';

// A fake tutor answers in milliseconds, so a fixed 250ms wait per turn made the offline eval tests
// mostly sleep (95s of `pnpm check`). The wait starts short and grows, so a live turn still polls rarely.
test('a turn that settles at once is seen within a few milliseconds, not after a fixed wait', async () => {
	let reads = 0;
	const engine = { snapshot: async () => {
		reads += 1;
		return { submissions: [{ id: '1', ...(reads > 1 ? { outcome: 'completed' } : {}) }] } as unknown as Snapshot;
	} } as unknown as Engine;
	const started = performance.now();
	await settled(engine, 'c', '1', 20_000);
	assert.equal(reads, 2);
	assert.ok(performance.now() - started < 100, `settled after ${Math.round(performance.now() - started)}ms`);
});

test('a slow turn is polled at most every 250ms', async () => {
	const waits: number[] = [];
	let reads = 0;
	const engine = { snapshot: async () => {
		reads += 1;
		return { submissions: [{ id: '1', ...(reads > 12 ? { outcome: 'completed' } : {}) }] } as unknown as Snapshot;
	} } as unknown as Engine;
	await settled(engine, 'c', '1', 20_000, async (ms) => { waits.push(ms); });
	assert.equal(waits.length, 12);
	assert.ok(waits.every((ms, i) => ms <= 250 && (i === 0 || ms >= waits[i - 1]!)), waits.join(','));
	assert.equal(waits.at(-1), 250);
});
