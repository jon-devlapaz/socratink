// Rules about tests, evals and workflows: see scripts/check-guards.mjs.
import { CODE, isFunction, isTest, method, nodes, tool, words, workflow } from './helpers.mjs';

/** The jobs of a workflow: { name, body, at }. */
const jobs = (text) => {
	const start = text.search(/^jobs:/m);
	return start === -1 ? [] : [...text.slice(start).matchAll(/^ {2}([\w-]+):\n((?: {3,}.*\n?|\s*\n)*)/gm)].map((match) => ({ name: match[1], body: match[2], at: start + match.index }));
};

export const rules = {
	'paid-step-names-no-model': {
		on: workflow,
		find: ({ text }) => [...text.matchAll(/^( *)- (?:name|uses|run|id):[\s\S]*?(?=^\1- |(?![\s\S]))/gm)].filter(([step]) => {
			const live = step.replace(/^\s*#.*$/gm, '');
			return /\bnode evals\/\S+[^\n]* --live\b/.test(live) && !/^\s*SOCRATINK_TUTOR_MODEL: *\S/m.test(live);
		}).map((match) => ({ at: match.index, what: match[0].split('\n')[0] })),
		stops: 'a paid eval runs on the cheap fallback model, not the one learners get, and its numbers say nothing about the app (#410, #439)',
		fix: 'Set SOCRATINK_TUTOR_MODEL in the env of the step.',
	},
	'silenced-types': {
		on: (file) => /^(?:src|api|evals|vite)/.test(file) && /\.[cm]?tsx?$/.test(file),
		find: ({ text }) => [...text.matchAll(/@ts-(?:ignore|expect-error|nocheck)\b/g)].map((match) => ({ at: match.index, what: match[0] })),
		stops: 'the type check passes on a clean checkout and fails on any machine that has built, because the silenced import exists only after a build',
		fix: 'Give the thing a type: `declare module` for a built file (api/dist-modules.d.ts), or narrow the value.',
	},
	'check-skipped-by-check': {
		on: (file) => /^\.github\/workflows\/.*\.ya?ml$/.test(file),
		find: ({ text }) => {
			if (!/^\s+schedule:/m.test(text)) return [];
			const live = text.replace(/#.*$/gm, (part) => ' '.repeat(part.length));
			return live.split(/^(?= {2}[\w-]+:\s*$)/m).reduce(({ at, found }, job) => {
				const checks = [...job.matchAll(/^( *)- name: *['"]?(?:Check(?! out)|Verify|Probe)\b[\s\S]*?(?=^\1- |(?![\s\S]))/gm)];
				return { at: at + job.length, found: [...found, ...checks.slice(1).filter(([step]) => !/^\s*if:.*(?:always|failure|cancelled)\(\)/m.test(step))
					.map((match) => ({ at: at + match.index, what: match[0].split('\n')[0].trim() }))] };
			}, { at: 0, found: [] }).found;
		},
		stops: 'the public health check fails, and the monitor skips the read of the errors that would explain it (#94)',
		fix: 'Give each later check `if: always() && !cancelled()`.',
	},
	'impatient-first-load': {
		on: tool,
		find: ({ text }) => (/setDefaultTimeout\((?:\d{1,3}|[1-9]_?\d{3})\)/.test(text) ? words(/\.goto\([^(){}]*\)/g)({ text }) : []),
		stops: 'a browser test fails when other tests run beside it, because the first page load takes longer than the file\'s short limit (#376)',
		fix: 'Give the first load its own limit: page.goto(origin, { timeout: 20_000 }).',
	},
	'seed-on-a-fixed-day': {
		on: (file) => /^evals\//.test(file) && !/^evals\/archive\//.test(file) && CODE.test(file) && !isTest(file),
		find: ({ text }) => (/\bDate\.now\(\)|\bnew Date\(\)/.test(text) ? words(/['"`]20\d\d-\d\d-\d\dT[\d:.]+Z['"`]/g)({ text }) : []),
		stops: 'an eval that also reads the real clock goes red a day later with no code change: its seeded rooms have come due (#425)',
		fix: 'Count back from the run: new Date(Date.now() - 60 * 60 * 1000).toISOString().',
	},
	'old-build-tested': {
		on: (file) => tool(file) && !isTest(file) && file !== 'scripts/dist-freshness.mjs',
		find: ({ text }) => (/\b(?:refuseStaleDist|staleDist)\(|'pnpm', \['build'\]/.test(text) ? [] : words(/['"`/]dist\/server\.mjs['"`]|\bcp(?:Sync)?\([^;\n]*['"]dist['"]/g)({ text }).slice(0, 1)),
		stops: 'a smoke passes or fails on the last build, not on the code being tested (#431)',
		fix: 'Call refuseStaleDist() (scripts/dist-freshness.mjs) first.',
	},
	'focus-while-hidden': {
		on: tool,
		find: nodes((node, parents, text) => {
			if (method(node) !== 'focus') return false;
			const target = node.callee.object;
			const enabled = /:enabled\b/;
			if (target.type !== 'Identifier') return enabled.test(text.slice(target.start, target.end));
			const made = [...text.slice(0, node.start).matchAll(new RegExp(`\\b${target.name} = [^;\\n]*`, 'g'))].at(-1);
			return Boolean(made) && enabled.test(made[0]) && !/waitFor\(|toBeVisible\(/.test(text.slice(made.index, node.start));
		}),
		stops: 'a browser check fails at random: the message box is enabled but still hidden, and focus() on a hidden box does nothing (#443)',
		fix: 'Wait for it to be visible (waitFor or toBeVisible), then focus it.',
	},
	'measured-mid-resize': {
		on: tool,
		find: nodes((node, parents, text) => {
			if (method(node) !== 'setViewportSize') return false;
			const around = parents.filter(isFunction).at(-1);
			const after = text.slice(node.end, around?.end ?? text.length);
			const read = after.search(/\.boundingBox\(|getBoundingClientRect\(/);
			return read !== -1 && !/requestAnimationFrame|\bwaitFor|\bexpect(?:\.poll)?\(|\.goto\(|\.reload\(|\.click\(|\.wheel\(|\bsettled?\(/.test(after.slice(0, read));
		}),
		stops: 'a layout test fails at random: it measures one key at the old width (#517)',
		fix: 'After setViewportSize, wait two animation frames, or for something that shows the new width.',
	},
	'time-with-no-whole-hour': {
		on: tool,
		find: nodes((node) => Boolean(node.regex) && /\\d(?:\{1,2\}|\+|\{2\})?:\\d(?:\{2\}|\\d|\+)(?!\)\?)[^)]*\[?[AP]/.test(node.regex.pattern) && /M\b|M\\/.test(node.regex.pattern)),
		stops: 'a journey fails whenever the check falls on a whole hour, which the app writes as "4 PM" (#584)',
		fix: 'Build the time with checkTimeWords, or make the minutes optional: \\d{1,2}(?::\\d{2})?.',
	},
	'server-left-open': {
		on: tool,
		find: nodes((node, parents, text) => {
			if (method(node) !== 'launch' || parents.some((parent, index) => parent.type === 'TryStatement' && parents[index + 1] === parent.block)) return false;
			const around = parents.filter(isFunction).at(-1);
			const before = text.slice(around?.start ?? 0, node.start);
			if (!/\b(?:listenOnFreePort|startStaticServer|createServer)\(/.test(before)) return false;
			// A file that starts them in before() closes them in after(), which runs when before() fails too.
			const hooked = parents.some((parent) => parent.type === 'CallExpression' && parent.callee.name === 'before');
			return !/\bafter\(/.test(hooked || !around ? text : before);
		}),
		stops: 'with no browser on the machine a test file never ends: the web server it started is still open (#699)',
		fix: 'Register the closing (t.after) before the launch, or launch in a try that closes the server.',
	},
	'wait-that-says-nothing': {
		on: tool,
		find: nodes((node, parents, text) => {
			if (node.type !== 'ThrowStatement' || node.argument.type !== 'NewExpression' || node.argument.arguments[0]?.type !== 'Literal') return false;
			// The throw comes straight after a loop that sleeps between reads: the wait ran out.
			const body = parents.at(-1);
			const before = body?.type === 'BlockStatement' && isFunction(parents.at(-2)) ? body.body[body.body.indexOf(node) - 1] : undefined;
			return /^(?:For|While|DoWhile)Statement$/.test(before?.type ?? '') && /\b(?:delay|sleep|setTimeout|wait\w*)\(/.test(text.slice(before.start, before.end));
		}),
		stops: 'a wait runs out and says only "not reached", so nobody can tell what it stopped on (#699)',
		fix: 'Put the last value read, or what was waited for, in the message.',
	},
	'browsers-downloaded-in-ci': {
		on: (file) => /^\.github\/workflows\//.test(file),
		find: ({ text }) => [...text.matchAll(/^( *)- uses: \.\/\.github\/actions\/setup\n((?:\1 .*\n?)*)/gm)].filter((match) => !/browsers: 'false'/.test(match[2]))
			.map((match) => ({ at: match.index, what: match[0].split('\n')[0].trim() })),
		stops: 'a slow package mirror hangs the browser download, and good PRs go red with no test run (#657, #662)',
		fix: "Pass `browsers: 'false'` and run in Playwright's image, or use the runner's own Chrome.",
	},
	'job-cut-short': {
		on: (file) => /^\.github\/workflows\//.test(file),
		find: ({ text }) => jobs(text).filter(({ body }) => /uses: \.\/\.github\/actions\/setup/.test(body)
			&& Number(/^ {4}timeout-minutes: (\d+)/m.exec(body)?.[1] ?? 0) < 15).map(({ name, at }) => ({ at, what: name })),
		stops: 'CI stops a job whose every step passed: the journeys took 9m45s of a 10 minute limit (#521)',
		fix: 'Give a job that installs the app and runs tests at least 15 minutes, and always a limit.',
	},
};

export const treeRules = {
	'check-only-ci-runs': {
		find: (files) => {
			const set = new Set([...files].filter(([file]) => workflow(file)).flatMap(([, text]) => [...text.matchAll(/^\s+([A-Z][A-Z\d_]+): ['"]?(?:1|true)['"]?\s*$/gm)].map((match) => match[1])));
			return [...files].filter(([file]) => tool(file)).flatMap(([file, text]) => [...text.matchAll(/process\.env\.([A-Z][A-Z\d_]+) === ['"](?:1|true)['"]/g)]
				.filter((match) => set.has(match[1]) && !/^(?:CI|VERCEL)$/.test(match[1])).map((match) => ({ file, what: match[1] })));
		},
		stops: 'the documented command passes in 2 seconds and CI fails on the same script, because only CI turns its browser checks on (#701)',
		fix: 'Run the checks unless the variable is \'0\', and say in the last line when they were left out.',
	},
};

const A = 'api/a.ts';
const M = '.github/workflows/monitor.yml';
const W = '.github/workflows/ci.yml';
const Y = '.github/workflows/tutor-eval.yml';
const T = 'scripts/a.test.mjs';
const monitor = (condition) => `on:\n  schedule:\n    - cron: '0 * * * *'\njobs:\n  monitor:\n    steps:\n      - name: Check out reviewed monitor\n        uses: actions/checkout\n      - name: Check public app\n        run: node health.mjs\n      - name: Check runtime failures\n${condition}        run: node monitor.mjs\n`;
/** [file, the code that broke, its fix]: what scripts/check-guards.test.mjs runs each rule on. */
export const past = {
	'paid-step-names-no-model': [
		[Y, "      - name: Run the eval\n        env:\n          EVAL_RUNS: ${{ steps.plan.outputs.runs }}\n        run: |\n          node evals/tutor/cli.ts --live --runs \"$EVAL_RUNS\"\n",
			"      - name: Run the eval\n        env:\n          EVAL_RUNS: ${{ steps.plan.outputs.runs }}\n          SOCRATINK_TUTOR_MODEL: ${{ inputs.tutor == 'sol' && 'gpt-6.2-sol' || '' }}\n        run: |\n          node evals/tutor/cli.ts --live --runs \"$EVAL_RUNS\"\n"],
		[Y, "      - name: Run the gold set\n        env:\n          AI_GATEWAY_API_KEY: ${{ secrets.AI_GATEWAY_API_KEY }}\n        run: node evals/tutor/skill-map-gold.ts --live\n",
			"      - name: Run the gold set\n        env:\n          SOCRATINK_TUTOR_MODEL: ${{ inputs.grader == 'sol' && 'gpt-6.2-sol' || '' }}\n        run: node evals/tutor/skill-map-gold.ts --live\n"],
	],
	'silenced-types': [[A, "// @ts-expect-error Vite generates this entry during `pnpm build`.\nimport app from '../dist/app.mjs';", "import app from '../dist/app.mjs';"]],
	'check-skipped-by-check': [[M, monitor(''), monitor('        if: always() && !cancelled()\n')]],
	'impatient-first-load': [[T, 'page.setDefaultTimeout(3000);\nawait page.goto(origin);', 'page.setDefaultTimeout(3000);\nawait page.goto(origin, { timeout: 20_000 });']],
	'seed-on-a-fixed-day': [['evals/tutor/a.ts', "const now = Date.now();\nplace({ at: '2026-12-06T12:00:00.000Z' });", 'const now = Date.now();\nplace({ at: new Date(now - 60 * 60 * 1000).toISOString() });']],
	'old-build-tested': [['scripts/smoke.mjs', "spawn(process.execPath, ['dist/server.mjs']);", "refuseStaleDist();\nspawn(process.execPath, ['dist/server.mjs']);"]],
	'focus-while-hidden': [
		['scripts/ui-browser-smoke.mjs', "await page.locator('#message:enabled').focus();", "const composer = page.locator('#message:enabled');\nawait composer.waitFor({ state: 'visible' });\nawait composer.focus();"],
		['scripts/ui-browser-smoke.mjs', "const composer = page.locator('#message:enabled');\nawait composer.focus();", "const composer = page.locator('#message:enabled');\nawait expect(composer).toBeVisible();\nawait composer.focus();"],
	],
	'measured-mid-resize': [[T, 'test(async () => { await page.setViewportSize(size); const box = await key.boundingBox(); });',
		'test(async () => { await page.setViewportSize(size); await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); const box = await key.boundingBox(); });']],
	'time-with-no-whole-hour': [['.claude/skills/verify-socratink/journeys/a.mjs', 'assert.match(key, /(today|tomorrow) at \\d{1,2}:\\d{2} [AP]M/u);', 'assert.match(key, /(today|tomorrow) at \\d{1,2}(?::\\d{2})?\\s[AP]M/u);']],
	'server-left-open': [['scripts/a-browser.mjs', 'async function open() { const server = await createServer(); await listenOnFreePort(server); const browser = await chromium.launch({ headless: true }); return { server, browser }; }',
		'async function open() { const server = await createServer(); try { await listenOnFreePort(server); return { server, browser: await chromium.launch({ headless: true }) }; } catch (error) { await server.close(); throw error; } }']],
	'wait-that-says-nothing': [['scripts/a.mjs', "async function until(read) { for (let i = 0; i < 9; i++) { if (await read()) return; await delay(20); } throw new Error('Expected state was not reached.'); }",
		'async function until(read) { for (let i = 0; i < 9; i++) { if (await read()) return; await delay(20); } throw new Error(`Expected state was not reached. Last: ${seen}`); }']],
	'browsers-downloaded-in-ci': [[W, 'jobs:\n  gate:\n    steps:\n      - uses: ./.github/actions/setup\n      - run: x\n', "jobs:\n  gate:\n    steps:\n      - uses: ./.github/actions/setup\n        with:\n          browsers: 'false'\n      - run: x\n"]],
	'job-cut-short': [[W, "jobs:\n  journeys:\n    timeout-minutes: 10\n    steps:\n      - uses: ./.github/actions/setup\n", "jobs:\n  journeys:\n    timeout-minutes: 15\n    steps:\n      - uses: ./.github/actions/setup\n"]],
};
export const pastTrees = {
	'check-only-ci-runs': [
		{ [W]: "env:\n  REVEAL_BROWSER: '1'\n", 'scripts/smoke.mjs': "if (process.env.REVEAL_BROWSER === '1') run();" },
		{ [W]: "env:\n  REVEAL_BROWSER: '1'\n", 'scripts/smoke.mjs': "if (process.env.REVEAL_BROWSER !== '0') run();" },
	],
};
