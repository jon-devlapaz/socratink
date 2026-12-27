import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveImport, testsFor } from './test-for.mjs';

const sources = new Map(Object.entries({
	'src/learning/rungs.ts': "export const rung = 1;",
	'src/server/judge.ts': "import { rung } from '../learning/rungs.ts';",
	'src/ui/card.tsx': "import { cn } from '@/lib/utils';",
	'src/ui/lib/utils.ts': 'export const cn = 1;',
	'src/ui/orphan.tsx': 'export const Orphan = 1;',
	'src/learning/rungs.test.ts': "import { rung } from './rungs.ts';",
	'scripts/judge.test.mjs': "import '../src/server/judge.ts';",
	'scripts/card.test.mjs': "const { Card } = await import('../src/ui/card.tsx');",
	'scripts/page.test.mjs': "import { chromium } from 'playwright';\nimport './harness.mjs';",
	'scripts/harness.mjs': "import { rung } from '../src/learning/rungs.ts';",
}));

test('a source file lists the tests that import it directly first, then the ones that reach it through other files', () => {
	const { tests, unreached } = testsFor(['src/learning/rungs.ts'], sources);
	assert.deepEqual(tests.map(({ file, direct, browser }) => [file, direct, browser]), [
		['src/learning/rungs.test.ts', true, false],
		['scripts/judge.test.mjs', false, false],
		['scripts/page.test.mjs', false, true],
	]);
	assert.deepEqual(unreached, []);
});

test('the @/ alias and a dynamic import both count', () => {
	assert.deepEqual(testsFor(['src/ui/lib/utils.ts'], sources).tests.map(({ file }) => file), ['scripts/card.test.mjs']);
	assert.deepEqual(resolveImport('src/ui/card.tsx', '@/lib/utils', (file) => sources.has(file)), { file: 'src/ui/lib/utils.ts' });
});

test('a changed test file lists itself, and a file no test imports is named instead of printing nothing', () => {
	assert.deepEqual(testsFor(['scripts/judge.test.mjs'], sources).tests.map(({ file }) => file), ['scripts/judge.test.mjs']);
	assert.deepEqual(testsFor(['src/ui/orphan.tsx'], sources), { tests: [], unreached: ['src/ui/orphan.tsx'] });
});
