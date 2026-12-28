import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the paid eval workflow's safety rules, so an edit cannot quietly undo them:
// an input pasted into shell text (script injection), the key handed to a
// dependency install, an unpinned action, or a run without the approval gate.
const workflow = readFileSync(new URL('../../.github/workflows/tutor-eval.yml', import.meta.url), 'utf8');
const steps = workflow.split(/^ {6}- name: /mu).slice(1).map((step) => ({ name: step.split('\n')[0] ?? '', body: step }));

function runScripts(body: string): string[] {
	const lines = body.split('\n');
	const scripts: string[] = [];
	for (const [index, line] of lines.entries()) {
		const match = /^(\s*)run: ?(.*)$/u.exec(line);
		if (!match) continue;
		const indent = match[1]?.length ?? 0;
		if (match[2] && match[2] !== '|') { scripts.push(match[2]); continue; }
		const block: string[] = [];
		for (const next of lines.slice(index + 1)) {
			if (next.trim() && next.search(/\S/u) <= indent) break;
			block.push(next);
		}
		scripts.push(block.join('\n'));
	}
	return scripts;
}

test('no workflow expression is pasted into shell text; inputs arrive as environment variables', () => {
	for (const step of steps) {
		for (const script of runScripts(step.body)) assert.doesNotMatch(script, /\$\{\{/u, `step "${step.name}" pastes an expression into its script`);
	}
});

test('the model key reaches only the doctor and the eval steps, never an install', () => {
	const holders = steps.filter((step) => step.body.includes('secrets.AI_GATEWAY_API_KEY')).map((step) => step.name);
	assert.deepEqual(holders, ['Check the model route (doctor)', 'Run the eval on the ref under test', 'Run the eval on the comparison ref',
		'Run the gold set on the ref under test', 'Run the gold set on the comparison ref', 'Run the early map test on the ref under test']);
});

test('the OpenAI key reaches only the two tutor eval steps when the tutor is Sol, the two gold steps when the grader is Sol, the gauntlet question test and the model sweep', () => {
	const holders = steps.filter((step) => step.body.includes('secrets.OPENAI_API_KEY'));
	assert.deepEqual(holders.map((step) => step.name), ['Run the eval on the ref under test', 'Run the eval on the comparison ref',
		'Run the gold set on the ref under test', 'Run the gold set on the comparison ref', 'Run the gauntlet question test on the ref under test',
		'Run the model sweep on the ref under test']);
	const [candidate, base, goldCandidate, goldBase, gauntlet, sweep] = holders;
	assert.match(sweep?.body ?? '', /if: inputs\.suite == 'role-sweep'/u, 'only its own suite gets both keys');
	for (const gold of [goldCandidate, goldBase]) {
		assert.match(gold?.body ?? '', /JON_LOCAL_API_KEY: \$\{\{ inputs\.grader == 'sol' && secrets\.OPENAI_API_KEY \|\| '' \}\}/u, 'the gold set gets the key only when Sol grades');
		assert.match(gold?.body ?? '', /SOCRATINK_TUTOR_MODEL: \$\{\{ inputs\.grader == 'sol' && 'gpt-6\.2-sol' \|\| inputs\.grader == 'claude' && 'claude-sonnet-5-5' \|\| inputs\.grader == 'claude-5-6' && 'claude-sonnet-5-6' \|\| '' \}\}/u, 'a Sol or Claude grader runs that model');
		assert.match(gold?.body ?? '', /ANTHROPIC_API_KEY: \$\{\{ startsWith\(inputs\.grader, 'claude'\) && secrets\.ANTHROPIC_API_KEY \|\| '' \}\}/u, 'the gold set gets the Anthropic key only when Claude grades');
	}
	assert.match(workflow, /grader:\n(?: {8}.*\n)*? {8}options: \[gateway, sol, claude, claude-5-6\]\n {8}default: gateway$/mu, 'gold runs grade on the gateway unless asked, so old runs stay comparable');
	assert.match(gauntlet?.body ?? '', /if: inputs\.suite == 'gauntlet-questions'/u, 'only its own suite gets the key');
	assert.match(candidate?.body ?? '', /JON_LOCAL_API_KEY: \$\{\{ inputs\.tutor == 'sol' && secrets\.OPENAI_API_KEY \|\| '' \}\}/u);
	assert.match(base?.body ?? '', /JON_LOCAL_API_KEY: \$\{\{ \(inputs\.compare_tutor != 'none' && inputs\.compare_tutor \|\| inputs\.tutor\) == 'sol' && secrets\.OPENAI_API_KEY \|\| '' \}\}/u);
});

test('the Anthropic key reaches only the two tutor eval steps, when that side\'s tutor is claude or Haiku plays the learner, the two gold steps when the grader is claude, the open-set grader test and the model sweep', () => {
	const holders = steps.filter((step) => step.body.includes('secrets.ANTHROPIC_API_KEY'));
	assert.deepEqual(holders.map((step) => step.name), ['Run the eval on the ref under test', 'Run the eval on the comparison ref',
		'Run the gold set on the ref under test', 'Run the gold set on the comparison ref', 'Run the open-set grader test on the ref under test',
		'Run the model sweep on the ref under test']);
	assert.match(holders[4]?.body ?? '', /if: inputs\.suite == 'open-set-grader'/u, 'only its own suite gets the key');
	const [candidate, base] = holders;
	assert.match(candidate?.body ?? '', /ANTHROPIC_API_KEY: \$\{\{ \(startsWith\(inputs\.tutor, 'claude'\) \|\| inputs\.learner == 'haiku'\) && secrets\.ANTHROPIC_API_KEY \|\| '' \}\}/u);
	assert.match(base?.body ?? '', /ANTHROPIC_API_KEY: \$\{\{ \(startsWith\(inputs\.compare_tutor != 'none' && inputs\.compare_tutor \|\| inputs\.tutor, 'claude'\) \|\| inputs\.learner == 'haiku'\) && secrets\.ANTHROPIC_API_KEY \|\| '' \}\}/u);
});

test('the Jev key reaches only the model sweep, and only when a Jev setup is named', () => {
	const holders = steps.filter((step) => step.body.includes('secrets.TYPESAFE_API_KEY'));
	assert.deepEqual(holders.map((step) => step.name), ['Run the model sweep on the ref under test']);
	assert.match(holders[0]?.body ?? '', /TYPESAFE_API_KEY: \$\{\{ contains\(inputs\.roles, 'help'\) && contains\(format\(',\{0\}', inputs\.setups\), ',jev-'\) && secrets\.TYPESAFE_API_KEY \|\| '' \}\}/u);
});

test('a compare_tutor run with no compare ref checks out the ref under test twice, so only the model differs', () => {
	const expand = steps.find((step) => step.name.startsWith('Expand short commit ids'));
	assert.match(expand?.body ?? '', /elif \[ "\$COMPARE_TUTOR" != none \]; then echo "compare=\$ref"/u);
	for (const name of ['Check out the comparison ref', 'Run the eval on the comparison ref']) {
		assert.match(steps.find((step) => step.name === name)?.body ?? '', /steps\.refs\.outputs\.compare != ''/u, `${name} skips a compare_tutor run`);
	}
});

test('every action is pinned to a commit, the job waits for the tutor-eval environment, and runs are one at a time', () => {
	const uses = [...workflow.matchAll(/^\s*uses: (\S+)/gmu)].map((match) => match[1] ?? '');
	assert.ok(uses.length > 0);
	for (const action of uses) assert.match(action, /@[0-9a-f]{40}$/u, `${action} is not pinned to a commit`);
	assert.match(workflow, /^ {4}environment: tutor-eval$/mu);
	assert.match(workflow, /^on:\n {2}workflow_dispatch:/mu, 'the paid run starts only by hand');
	assert.match(workflow, /^ {2}group: tutor-eval$/mu);
	assert.match(workflow, /^permissions:\n {2}contents: read$/mu);
});

test('checkout gets full commit ids, because actions/checkout cannot fetch a short one', () => {
	const checkouts = steps.filter((step) => step.name.startsWith('Check out the ref under test') || step.name.startsWith('Check out the comparison ref'));
	assert.equal(checkouts.length, 2);
	for (const step of checkouts) assert.match(step.body, /ref: \$\{\{ steps\.refs\.outputs\.(ref|compare) \}\}/u, `step "${step.name}" checks out the raw input`);
	const expand = steps.find((step) => step.name.startsWith('Expand short commit ids'));
	assert.ok(expand, 'no step expands short commit ids');
	assert.match(expand.body, /\{7,39\}/u);
});

test('a gold run with no comparison ref is compared against the committed baseline from the harness checkout', () => {
	const summary = steps.find((step) => step.name.startsWith('Summarize the gold set'));
	assert.ok(summary, 'no step summarizes the gold set');
	assert.match(summary.body, /baseline=harness\/evals\/skill-map\/baseline\/gold\.json/u, 'the baseline comes from the workflow\'s own checkout');
	assert.match(summary.body, /elif \[ -f "\$baseline" \]; then\n\s+cp "\$baseline" results\/base\.json/u);
	assert.equal([...summary.body.matchAll(/--compare results\/base\.json results\/candidate\.json \|\| true/gu)].length, 2, 'both comparisons report and do not fail the job');
});

test('a Haiku learner plays the learner on both sides, so a tutor comparison keeps one learner', () => {
	for (const name of ['Run the eval on the ref under test', 'Run the eval on the comparison ref']) {
		assert.match(steps.find((step) => step.name === name)?.body ?? '', /SOCRATINK_LEARNER_MODEL: \$\{\{ inputs\.learner == 'haiku' && 'claude-haiku-5-5' \|\| '' \}\}/u, name);
	}
});

test('the guard pack gate runs only for --only guards and holds no key', () => {
	const gate = steps.find((step) => step.name.startsWith('Gate the guard pack'));
	assert.match(gate?.body ?? '', /if: always\(\) && inputs\.suite == 'tutor' && inputs\.only == 'guards' && steps\.plan\.outcome == 'success'/u);
	assert.match(gate?.body ?? '', /ci\.ts guard results\/candidate\.json/u);
	assert.doesNotMatch(gate?.body ?? '', /secrets\./u);
});

test('pnpm eval:tutor:ci accepts exactly the suites the workflow offers', async () => {
	const { suites } = await import('./remote.ts');
	const options = /suite:\n(?:\s+.*\n)*?\s+options: \[([^\]]+)\]/u.exec(workflow)?.[1]?.split(',').map((name) => name.trim());
	assert.deepEqual([...suites].sort(), [...(options ?? [])].sort(), 'a CLI suite the workflow lacks makes GitHub refuse the dispatch');
});

test('each side runs Sonnet 5.6 when asked for claude-5-6, and the command line offers the same models as the workflow', async () => {
	const { tutors, graders } = await import('./remote.ts');
	const options = (input: string) => new RegExp(`^ {6}${input}:\\n(?: {8}.*\\n)*? {8}options: \\[([^\\]]+)\\]`, 'mu').exec(workflow)?.[1]?.split(', ');
	assert.deepEqual(options('tutor'), tutors);
	assert.deepEqual(options('compare_tutor'), ['none', ...tutors]);
	assert.deepEqual(options('grader'), graders);
	const model = (name: string) => /SOCRATINK_TUTOR_MODEL: (.+)/u.exec(steps.find((step) => step.name === name)?.body ?? '')?.[1] ?? '';
	assert.ok(model('Run the eval on the ref under test').includes("inputs.tutor == 'claude-5-6' && 'claude-sonnet-5-6'"));
	assert.ok(model('Run the eval on the comparison ref').includes("(inputs.compare_tutor != 'none' && inputs.compare_tutor || inputs.tutor) == 'claude-5-6' && 'claude-sonnet-5-6'"));
});

test('a gold run names the grader beside Approve, not the tutor choice it never calls', () => {
	assert.match(workflow, /^ {4}name: Tutor eval on .*inputs\.suite == 'skill-map-gold' && format\('grader \{0\}', inputs\.grader\) \|\| .*\|\| inputs\.tutor \}\}/mu);
});

test('the sweep names its jobs, setups, runs and spending limit beside Approve, and passes the limit on', () => {
	assert.match(workflow, /^ {4}name: Tutor eval on .*inputs\.suite == 'role-sweep' && format\('sweep of \{0\} on \{1\}, \{2\} run\(s\) on the \{4\} set, tutor scenarios \{5\}, at most \$\{3\}', inputs\.roles, inputs\.setups, inputs\.runs, inputs\.max_dollars, inputs\.conversations, inputs\.only\)/mu);
	const sweep = steps.find((step) => step.name.startsWith('Run the model sweep'));
	assert.match(sweep?.body ?? '', /SWEEP_MAX_DOLLARS: \$\{\{ inputs\.max_dollars \}\}/u);
	assert.match(sweep?.body ?? '', /--max-dollars "\$SWEEP_MAX_DOLLARS"/u);
});
