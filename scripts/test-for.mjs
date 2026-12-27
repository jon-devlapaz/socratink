// Lists the tests that reach a source file through imports, so "run only the tests for what you changed" is one
// command: `pnpm test:for src/learning/rungs.ts`. With no path it uses the files git sees as changed.
// `--run` runs the tests that need no browser, one file at a time. Browser tests are listed, not run: they need a
// fresh `pnpm build` and a browser. A UI file that no test imports is covered only by browser tests, which this
// cannot see: it says so instead of printing nothing.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

const CODE = /\.(?:ts|tsx|mjs)$/;
const TEST = /\.test\.(?:ts|tsx|mjs)$/;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"\n]+)['"]/g;

/** The file an import names, or the package name for a bare import. `@/` is src/ui (tsconfig.json). */
export function resolveImport(from, specifier, has) {
	if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return { package: specifier };
	const base = specifier.startsWith('@/') ? join('src/ui', specifier.slice(2)) : normalize(join(dirname(from), specifier));
	const file = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, join(base, 'index.ts')].find(has);
	return file ? { file } : {};
}

/** For each test file: every file it reaches through imports, and whether it reaches Playwright. */
export function reachOf(sources) {
	const has = (file) => sources.has(file);
	const direct = new Map();
	for (const [file, text] of sources) {
		const found = [...text.matchAll(IMPORT)].map((match) => resolveImport(file, match[1], has));
		direct.set(file, { files: found.flatMap((each) => each.file ?? []), browser: found.some((each) => /^playwright(\/|$)/.test(each.package ?? '')) });
	}
	const reach = new Map();
	for (const test of [...sources.keys()].filter((file) => TEST.test(file))) {
		const seen = new Set([test]);
		let browser = false;
		for (const queue = [test]; queue.length;) {
			const { files, browser: here } = direct.get(queue.pop());
			browser ||= here;
			for (const file of files) if (!seen.has(file)) { seen.add(file); queue.push(file); }
		}
		reach.set(test, { seen, browser });
	}
	return reach;
}

/** The tests for the changed files, nearest first: the test itself, then tests that import the file directly, then the rest. */
export function testsFor(changed, sources) {
	const reach = reachOf(sources);
	const has = (file) => sources.has(file);
	const imports = (test) => [...sources.get(test).matchAll(IMPORT)].flatMap((match) => resolveImport(test, match[1], has).file ?? []);
	const tests = [...reach].filter(([, { seen }]) => changed.some((file) => seen.has(file)))
		.map(([file, { browser }]) => ({ file, browser, direct: changed.includes(file) || imports(file).some((each) => changed.includes(each)) }))
		.sort((a, b) => Number(b.direct) - Number(a.direct) || a.file.localeCompare(b.file));
	const unreached = changed.filter((file) => CODE.test(file) && ![...reach.values()].some(({ seen }) => seen.has(file)));
	return { tests, unreached };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
	const args = process.argv.slice(2);
	const paths = args.filter((arg) => !arg.startsWith('--'));
	const changed = (paths.length ? paths : [...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')]).map((path) => normalize(path));
	const sources = new Map(git('ls-files', '--cached', '--others', '--exclude-standard', 'src', 'scripts', 'evals', ':(exclude)evals/archive')
		.filter((file) => CODE.test(file) && existsSync(file)).map((file) => [file, readFileSync(file, 'utf8')]));
	const { tests, unreached } = testsFor(changed, sources);
	const node = tests.filter((test) => !test.browser);
	const browser = tests.filter((test) => test.browser);
	if (!changed.length) console.log('No changed files. Name a path: pnpm test:for src/learning/rungs.ts');
	if (node.length) console.log(`No browser needed (${node.length}):\n${node.map((test) => `  node --import tsx --test ${test.file}${test.direct ? '' : '   # reaches it through other files'}`).join('\n')}`);
	if (browser.length) console.log(`Browser tests (${browser.length}); run pnpm build after your last src edit first:\n${browser.map((test) => `  node --import tsx --test ${test.file}`).join('\n')}`);
	for (const file of unreached) console.log(`${file}: no test imports it. ${file.startsWith('src/ui/') ? 'Browser tests load it from the built app; search scripts/ for its selectors or words.' : 'Search scripts/ for what it exports.'}`);
	if (args.includes('--run') && node.length) {
		const { NODE_TEST_CONTEXT, ...env } = process.env;
		const run = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=dot', '--test-concurrency=1', ...node.map((test) => test.file)], { stdio: 'inherit', env });
		process.exit(run.status ?? 1);
	}
}
