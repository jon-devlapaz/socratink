import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseSync } from 'vite';

const DDL = /\bCREATE\s+(?:UNIQUE\s+)?(?:TABLE|SCHEMA|INDEX)\b/;
const POSTGRES = /from 'pg'|\bAuthPgClient\b|\$1\b/;
const HIDDEN_TEXT = /«(?:\[A-Z|\(\?:\[A-Z|[A-Z]{2})|think>|\(no text\\?\)|\bno reveal\b|\bmark_reveal\|present_question\b/;
const TEXT_RULE = /\/(?:\\.|[^/\n])+\/[dgimsuy]*|\.(?:indexOf|lastIndexOf|startsWith|endsWith|includes|replaceAll|replace|split)\(\s*['"`][^'"`\n]*['"`]/g;

/** Top-level selectors with :hover in CSS that no @media (hover: hover) block wraps. */
function ungatedHover(css) {
	const stack = [];
	let selector = '';
	for (const char of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
		if (char === '{') {
			stack.push(selector.trim());
			selector = '';
		} else if (char === '}') {
			stack.pop();
			selector = '';
		} else if (char === ';') selector = '';
		else selector += char;
		if (char === '{' && /:hover\b/.test(stack.at(-1)) && !stack.some((each) => /hover:\s*hover/.test(each))) return true;
	}
	return false;
}

const stripCss = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Button selectors in buttons.css's shared shape list that no :focus-visible selector in src/ui/*.css names.
 * styles.css hides the browser's focus ring, so a control left off its focus lists shows nothing to a keyboard. */
function buttonsWithoutFocusCue(buttonsCss, files) {
	const shape = stripCss(buttonsCss).match(/([^{}]+)\{\s*display:\s*inline-flex/)?.[1].split(',').map((each) => each.trim()).filter(Boolean) ?? [];
	const focused = files.filter(({ file }) => /^src\/ui\/.*\.css$/.test(file))
		.flatMap(({ text }) => [...stripCss(text).matchAll(/([^{}]+)\{/g)].map((match) => match[1]).filter((selector) => selector.includes(':focus-visible')))
		.join(',');
	return shape.filter((selector) => {
		const name = selector.match(/[.#][\w-]+/)?.[0];
		return name && !new RegExp(`${name.replace(/[.#]/, '\\$&')}(?![\\w-])`).test(focused);
	});
}

/** Why each knip.json ignore exists. A new ignore needs a line here, so the reason is reviewed with it. */
const knipIgnoreReasons = {
	'.claude/skills/impeccable/**': 'Vendored by `npx impeccable install`; update with `npx impeccable update`.',
	'.agents/skills/impeccable/**': 'Vendored by `npx impeccable install` for Codex; update with `npx impeccable update`.',
	java: 'scripts/verify-formal.mjs runs TLC; CI has Java.',
	pmset: 'evals/tutor/live.ts reads the battery state on macOS only.',
	'/sound-cues.ts': 'scripts/sound-cues.test.mjs imports it inside the browser page.',
};

function unexplainedKnipIgnore(text) {
	const config = JSON.parse(text);
	return Object.entries(config).filter(([key]) => key.startsWith('ignore')).flatMap(([, value]) => [value].flat())
		.some((entry) => !Object.hasOwn(knipIgnoreReasons, entry));
}

// Exempt only the existing writer expressions and the independent audit, not their files.
const forwardSeen = '...(context.seenHelp === undefined ? {} : { seenHelp: context.seenHelp })';
const helpExceptions = {
	'src/learning/skill-map.ts': ['const aided = check.aided || helpedRooms.some', forwardSeen],
	'src/learning/skill-map-grader.ts': [forwardSeen],
	'src/server/skill-map-judge.ts': ['seenHelp: question.seenHelp'],
	'src/learning/taught-then-right.ts': ['check.seenHelp ?? check.aided'],
};

function readsRawHelp(text, files, file) {
	if (!/\b(?:aided|seenHelp)\b/.test(text)) return false;
	// Mask each exception once. A second use, even on the same line, is a new reader.
	for (const allowed of helpExceptions[file] ?? []) text = text.replace(allowed, (match) => match.replace(/\.(?:aided|seenHelp)\b/g, '.allowed'));
	const signal = (key, computed) => ['aided', 'seenHelp'].includes(computed ? key.value : key.name ?? key.value);
	function reads(node) {
		if (!node || typeof node !== 'object') return false;
		if (node.type === 'MemberExpression' && signal(node.property, node.computed)) return true;
		if (node.type === 'ObjectPattern' && node.properties.some((p) => p.key && signal(p.key, p.computed))) return true;
		return Object.values(node).some(reads);
	}
	return reads(parseSync(file, text).program);
}

export const rules = [
	{
		name: 'help-decision',
		applies: (file) => /^(src|api)\/.*\.[cm]?[jt]sx?$/.test(file) && file !== 'src/learning/help.ts',
		check: readsRawHelp,
		fix: 'reads raw assistance signals. Use helpOf() or helpedFor() in src/learning/help.ts instead.',
	},
	{
		name: 'postgres-setup-retries',
		applies: (file) => /^(src|api)\/.*\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== 'src/server/setup-once.ts',
		check: (text) => DDL.test(text) && POSTGRES.test(text) && !/\bsetupOnce\(/.test(text),
		fix: 'sends schema setup to Postgres without setupOnce(). Wrap the setup in setupOnce() from src/server/setup-once.ts. '
			+ 'It runs on first use and forgets a failure, so the next request retries instead of the instance staying broken (#78, #80).',
	},
	{
		name: 'learner-text-owner',
		applies: (file) => /^(src|api)\/.*\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== 'src/learning/learner-text.ts',
		check: (text) => (text.match(TEXT_RULE) ?? []).some((rule) => HIDDEN_TEXT.test(rule)),
		fix: 'filters tutor text the learner must not see outside src/learning/learner-text.ts. Add the rule to '
			+ 'learnerVisibleText() or splitReasoning() there instead, so live and settled replies both drop it '
			+ '(#25, #117, #116, #131, #136 each fixed one path and missed the other).',
	},
	{
		name: 'hover-on-pointer-only',
		applies: (file) => /^src\/ui\/.*\.css$/.test(file),
		check: ungatedHover,
		fix: 'styles :hover outside @media (hover: hover) and (pointer: fine). On a phone a tap sets :hover and it sticks '
			+ 'after the finger lifts, so the fill stays on. Move the :hover selector into that media block; keep '
			+ ':focus-visible and :active selectors outside it (Emil Kowalski, mobile-native).',
	},
	{
		name: 'no-side-stripe',
		applies: (file) => /^src\/ui\/.*\.css$/.test(file),
		check: (css) => /box-shadow:\s*inset\s+-?[\d.]+(?:px|rem)\s+0\s+0\b|border-(?:left|inline-start)(?:-color)?:[^;]*var\(--accent\)/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')),
		fix: 'marks a row or box with a teal bar down one side. Jon called it "top tier AI slop" (2026-12-06) and Impeccable bans it. '
			+ 'Show a selected or current row with the teal wash on 12px corners instead (DESIGN.md, Paper and ink).',
	},
	{
		name: 'env-behind-config',
		applies: (file) => /^src\/.*\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)
			&& !/^src\/(?:config|server)\/|^src\/(?:app|app-factory|server)\.ts$/.test(file),
		check: (text) => /\bprocess\.env\b|\bimport\.meta\.env\b/.test(text),
		fix: 'reads the environment outside src/config/ and the server boundary. Read the value in src/config/ (or src/server/) '
			+ 'and pass it in, so a setting has one owner and the UI, the teaching policy and model routing stay testable without env.',
	},
	{
		name: 'button-focus-cue',
		applies: (file) => file === 'src/ui/buttons.css',
		check: buttonsWithoutFocusCue,
		fix: (missing) => `styles ${missing.join(', ')} as a button but gives no keyboard focus cue. styles.css hides the browser's ring, `
			+ 'so keyboard focus shows nothing there. Add each selector to the focus underline list in styles.css (or the 2px rule list for an icon), '
			+ 'and check it with controlsWithoutFocusCue in its journey (My maps dogfood, 2026-12-08).',
	},
	{
		name: 'output-committed',
		applies: (file) => /(?:^|\/)(?:dist|\.cache|\.?artifacts|coverage|logs|data|\.variate|\.audit|\.vercel|test-results|playwright-report)\//.test(file) || /\.tsbuildinfo$/.test(file),
		check: () => true,
		fix: 'is output of a build, a test or an eval, not source. Take it out of git and list its folder in .gitignore. '
			+ 'A folder dropped from .gitignore once put generated eval files in the repository.',
	},
	{
		name: 'knip-ignore-has-reason',
		applies: (file) => file === 'knip.json',
		check: unexplainedKnipIgnore,
		fix: 'ignores something with no reason. Delete the unused code or drop its `export` first. If the ignore must stay, '
			+ 'add its entry and reason to knipIgnoreReasons in scripts/check-structure.mjs.',
	},
];

export function findProblems(files) {
	return files.flatMap(({ file, text }) => rules.filter((rule) => rule.applies(file)).flatMap((rule) => {
		// A check returns true, or the names it found; some read the other files too.
		const found = rule.check(text, files, file);
		if (!found || found.length === 0) return [];
		return [`${file}: [${rule.name}] ${typeof rule.fix === 'function' ? rule.fix(found) : rule.fix}`];
	}));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' })
		.split('\0').filter((file) => rules.some((rule) => rule.applies(file)) && existsSync(file))
		.map((file) => ({ file, text: readFileSync(file, 'utf8') }));
	const problems = findProblems(files);
	if (problems.length) {
		console.error(`Structure check failed:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
		process.exit(1);
	}
	console.log(`Structure check: ${rules.length} rule(s) hold across ${files.length} files.`);
}
