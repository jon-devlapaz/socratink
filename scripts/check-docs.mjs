import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

/** AGENTS.md is loaded into every agent session, so each byte is paid on every task. */
export const ROOT_BUDGET = 1600;
const ROOT = 'AGENTS.md';
/** Generated text: Tinkery pins its files by hash. */
// Impeccable's skill is vendored by `npx impeccable install`; its docs name paths in other projects.
const SKIPPED = /^(?:runs\/|_system\/|_shared\/|stages\/|\.claude\/skills\/impeccable\/|\.agents\/skills\/impeccable\/)/;
const REPO_PATH = /^(?:src|scripts|api|evals|formal|\.claude|\.github|_system|_shared|stages)\/[\w./@[\]-]*$/;
const PNPM_BUILTIN = new Set(['install', 'exec', 'audit', 'add', 'dlx', 'run', 'i', 'remove', 'update']);

function references(text) {
	const paths = [];
	const scripts = [];
	const prose = text.replace(/```[\s\S]*?```/g, (block) => {
		scripts.push(...[...block.matchAll(/\bpnpm (?:run )?([a-z][\w:-]*)/g)].map((match) => match[1]));
		return '';
	});
	for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
		if (!/^(?:[a-z]+:|#)/i.test(target)) paths.push({ target: target.replace(/#.*$/, ''), relative: true });
	}
	for (const [, code] of prose.matchAll(/`([^`\n]+)`/g)) {
		scripts.push(...[...code.matchAll(/\bpnpm (?:run )?([a-z][\w:-]*)/g)].map((match) => match[1]));
		const target = code.replace(/[:#]\d[\d-]*$/, '').replace(/[.,;]$/, '');
		if (REPO_PATH.test(target) && !/(?:^|\/)\.env\b/.test(target)) paths.push({ target, relative: false });
	}
	return { paths, scripts };
}

export function findProblems(docs, { exists, scripts }) {
	return docs.flatMap(({ file, text }) => {
		const found = references(text);
		const problems = [];
		for (const { target, relative } of found.paths) {
			const path = normalize(relative ? join(dirname(file), target) : target).replace(/\/$/, '');
			if (!exists(path)) {
				problems.push(`${file}: [missing-path] names ${target}, which is not in the repo. Fix the name, or delete the sentence if the code now says it.`);
			}
		}
		for (const name of new Set(found.scripts)) {
			if (!PNPM_BUILTIN.has(name) && !scripts.has(name)) {
				problems.push(`${file}: [missing-script] names \`pnpm ${name}\`, which package.json does not define. Fix the name or delete the sentence.`);
			}
		}
		const bytes = Buffer.byteLength(text);
		if (file === ROOT && bytes > ROOT_BUDGET) {
			problems.push(`${file}: [root-budget] is ${bytes} bytes; the limit is ${ROOT_BUDGET}. Every agent session pays for this file. `
				+ 'Turn a rule a machine can check into a rule in scripts/check-structure.mjs or a test, and delete a line that restates code. '
				+ 'Raise the limit only with a measured gain (see the agent-text ablation in the PR that added this check).');
		}
		if (file === 'CLAUDE.md' && text.trim() !== `@${ROOT}`) {
			problems.push(`${file}: [claude-import] must hold only the line @${ROOT}. Claude Code loads this file and not ${ROOT}; put rules in ${ROOT} so every agent reads one source.`);
		}
		return problems;
	});
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' })
		.split('\0').filter((file) => file && existsSync(file));
	const docs = tracked.filter((file) => file.endsWith('.md') && !SKIPPED.test(file)).map((file) => ({ file, text: readFileSync(file, 'utf8') }));
	const problems = findProblems(docs, {
		exists: (path) => existsSync(path),
		scripts: new Set(Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).scripts)),
	});
	if (!docs.some(({ file }) => file === 'CLAUDE.md')) problems.push(`CLAUDE.md: [claude-import] is missing. Claude Code reads it and not ${ROOT}, so without it a session starts with none of the repo's rules. Put back the line @${ROOT}.`);
	if (problems.length) {
		console.error(`Docs check failed:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
		process.exit(1);
	}
	console.log(`Docs check: ${docs.length} docs name only paths and scripts that exist; ${ROOT} is within ${ROOT_BUDGET} bytes.`);
}
