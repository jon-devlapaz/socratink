import assert from 'node:assert/strict';
import test from 'node:test';
import { findProblems, ROOT_BUDGET } from './check-docs.mjs';

const repo = {
	exists: (path) => ['src/learning', 'src/config/session.ts', 'README.md', 'docs/guide.md', '.claude/skills/verify-socratink/SKILL.md'].includes(path),
	scripts: new Set(['check', 'eval:tutor:ci']),
};

test('missing-path fails on a link or a code path that is not in the repo, and names the fix', () => {
	const problems = findProblems([{
		file: 'AGENTS.md',
		text: 'See [setup](SETUP.md). Identity lives in `src/config/sessions.ts`. Run the journey in `.claude/skills/verify-app/SKILL.md`.',
	}], repo);
	assert.equal(problems.length, 3);
	for (const problem of problems) assert.match(problem, /\[missing-path\].*delete the sentence/);
});

test('missing-script fails on a pnpm script package.json does not define', () => {
	const problems = findProblems([{ file: 'README.md', text: 'Run `pnpm smoke:old`.\n```sh\npnpm check\npnpm verify:gone --fast\n```' }], repo);
	assert.deepEqual(problems.map((problem) => problem.match(/pnpm [\w:-]+/)[0]).sort(), ['pnpm smoke:old', 'pnpm verify:gone']);
});

test('passes real paths, links from a subfolder, web links, placeholders, local env files and pnpm built-ins', () => {
	assert.deepEqual(findProblems([
		{ file: 'AGENTS.md', text: 'Policy is in `src/learning/`, ids in `src/config/session.ts:12`. [Setup](README.md#verify), [site](https://example.com).' },
		{ file: 'docs/notes/x.md', text: '[guide](../guide.md) and `runs/<slug>/brief.md` and `src/ui/.env.local` and `scripts/*.mjs`.' },
		{ file: 'README.md', text: '```sh\npnpm install --frozen-lockfile\npnpm check\npnpm eval:tutor:ci --compare main\n```' },
	], repo), []);
});

test('root-budget fails when AGENTS.md outgrows its limit, and only AGENTS.md', () => {
	const text = 'x'.repeat(ROOT_BUDGET + 1);
	const problems = findProblems([{ file: 'AGENTS.md', text }, { file: 'README.md', text }], repo);
	assert.equal(problems.length, 1);
	assert.match(problems[0], /AGENTS\.md: \[root-budget\].*check-structure\.mjs/);
	assert.deepEqual(findProblems([{ file: 'AGENTS.md', text: 'x'.repeat(ROOT_BUDGET) }], repo), []);
});

test('claude-import fails when CLAUDE.md holds anything but the AGENTS.md import', () => {
	assert.deepEqual(findProblems([{ file: 'CLAUDE.md', text: '@AGENTS.md\n' }], repo), []);
	const problems = findProblems([{ file: 'CLAUDE.md', text: '@AGENTS.md\nAlways use tabs.\n' }], repo);
	assert.equal(problems.length, 1);
	assert.match(problems[0], /\[claude-import\].*put rules in AGENTS\.md/);
});
