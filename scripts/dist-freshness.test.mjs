import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { staleDist } from './dist-freshness.mjs';

function project() {
	const root = mkdtempSync(join(tmpdir(), 'dist-freshness-'));
	for (const path of ['src/ui', 'dist/client']) mkdirSync(join(root, path), { recursive: true });
	for (const path of ['src/ui/a.css', 'package.json', 'dist/server.mjs', 'dist/client/index.html']) writeFileSync(join(root, path), '');
	const at = (path, seconds) => utimesSync(join(root, path), seconds, seconds);
	at('src/ui/a.css', 100); at('package.json', 100); at('dist/server.mjs', 200); at('dist/client/index.html', 200);
	return { root, at };
}

test('dist/ built after every source file is fresh', () => {
	assert.equal(staleDist(project().root), undefined);
});

test('a source file edited after the build makes dist/ stale and names the file', () => {
	const { root, at } = project();
	at('src/ui/a.css', 300);
	assert.match(staleDist(root), /src\/ui\/a\.css changed after the last build.*pnpm build/u);
});

test('a missing build says to build', () => {
	assert.match(staleDist(mkdtempSync(join(tmpdir(), 'dist-freshness-'))), /missing\. Run pnpm build first/u);
});
