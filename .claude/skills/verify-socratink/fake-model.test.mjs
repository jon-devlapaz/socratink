import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, watch } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The learning-loop journey asks for one more failed grade while two may still be due. When the second ask replaced the
// first, a slow CI run dropped a failure and the journey failed at random (#582).
test('a second ask for failed grades adds to the ones still due, and a reset clears them', async (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'fake-model-'));
	const portFile = join(dir, 'port');
	const written = new Promise((resolve) => { const watcher = watch(dir, () => {
		try { const port = readFileSync(portFile, 'utf8'); if (port) { watcher.close(); resolve(port); } } catch { /* not written yet */ }
	}); });
	const model = spawn(process.execPath, [fileURLToPath(new URL('./fake-model.mjs', import.meta.url)), portFile], { stdio: 'ignore' });
	t.after(() => model.kill());
	const port = await written;
	const due = async (query) => (await (await fetch(`http://127.0.0.1:${port}/control/fail-grades?${query}`, { method: 'POST' })).json()).failGrades;
	assert.equal(await due('n=2'), 2);
	assert.equal(await due('n=1'), 3);
	assert.equal(await due('reset=1'), 0);
});
