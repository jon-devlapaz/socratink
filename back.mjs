// Puts one old bug at a time back into today's code and runs the checks that should notice. node back.mjs <kind> <i>/<n>, from the repo.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const [kind, part] = process.argv.slice(2);
const [i, n] = part.split('/').map(Number);
const home = new URL('.', import.meta.url).pathname;
const all = JSON.parse(readFileSync(`${home}back.json`, 'utf8')).filter((each) => each.kind === kind).filter((_, at) => at % n === i - 1);
const sh = (command, timeout = 480_000) => { const r = spawnSync('bash', ['-c', command], { encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 1e9, env: { ...process.env, REVEAL_BROWSER: '1', BROWSER_PROOF_DIR: '/tmp/proof' } }); return { rc: r.status ?? 'timeout', out: `${r.stdout}${r.stderr}` }; };
const skill = '.claude/skills/verify-socratink';
const run = (command) => (command.startsWith('JOURNEY ')
	? sh(`node ${skill}/control.mjs launch >/tmp/l 2>&1 || { cat /tmp/l; exit 97; }; node ${skill}/journeys/${command.slice(8)}; rc=$?; node ${skill}/control.mjs stop >/dev/null 2>&1; exit $rc`)
	: sh(command));
const bad = (out) => [...new Set([...out.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]).concat([...out.matchAll(/^FAIL.*$/gm)].map((m) => m[0])))];
const errors = (out) => [...out.matchAll(/^\s*(?:error: .*|.*(?:AssertionError|Error:).*)$/gm)].map((m) => m[0].trim().slice(0, 260)).slice(0, 8);
const tail = (out) => out.trim().split('\n').slice(-6).join(' / ').slice(-700);
sh('mkdir -p /tmp/proof');
console.log('PRE', sh(`git apply ${home}pre.patch && git -c user.name=x -c user.email=x@x commit -qam pre`).rc);
const base = new Map();
console.log('BUILD', sh('pnpm build').rc);
for (const { cmds } of all) for (const command of cmds) if (!base.has(command)) { let r = run(command); if (r.rc) r = run(command); base.set(command, r); console.log('BASE ' + JSON.stringify({ command, rc: r.rc, bad: bad(r.out), errors: r.rc ? errors(r.out) : [], tail: r.rc ? tail(r.out) : '' })); }
for (const { id, cmds } of all) {
	const applied = sh(`git apply --3way ${home}patches/${id}.patch`);
	const result = { id, applied: applied.rc, runs: [] };
	if (applied.rc) result.why = applied.out.slice(-300);
	else {
		const built = sh('pnpm build'); result.build = built.rc; if (built.rc) result.why = tail(built.out);
		for (const command of cmds) {
			if (base.get(command).rc) { result.runs.push({ command, rc: 'base red' }); continue; }
			const r = run(command);
			result.runs.push({ command, rc: r.rc, bad: bad(r.out), errors: r.rc ? errors(r.out) : [], tail: r.rc ? tail(r.out) : '' });
			if (r.rc) break;
		}
	}
	console.log('RESULT ' + JSON.stringify(result));
	sh('git reset -q --hard && git clean -fdq -e dist -e .cache');
}
