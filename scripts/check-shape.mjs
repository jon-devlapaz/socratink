// One shape scale and one accent (phone audit, 2026-12-12). Every corner uses a radius token, 50% for a circle,
// 0 or inherit. Verdigris teal marks only a due room and keyboard focus (DESIGN.md). A drawn shape that needs its
// own corners keeps them with a `free-shape:` comment on its line or the line above that says why; a teal use
// outside due and focus keeps it with a `brand-accent:` comment the same way. Nothing gets a bar down one side
// (DESIGN.md); a drawn line that is not a box edge, such as the path between rooms, keeps it with `side-line:`.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export const RADIUS_TOKENS = ['--radius-sm', '--radius-card', '--radius-pill', '--key-radius'];
const RADIUS = /(?<![\w-])(border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius)\s*:\s*([^;{}]+);/g;
const ACCENT = /var\(--accent\)/g;
const SIDE = /(?<![\w-])(border-(?:left|right|inline-start|inline-end))\s*:\s*([^;{}]+);/g;
/** Where teal belongs: focus, a due room, the text cursor and selection, the open History row, the focus ring. */
const ACCENT_SELECTOR = /:focus|data-due|-due\b|::selection|aria-current/;
const ACCENT_PROPERTY = /^\s*(caret-color|--color-ring)\s*:/;

/** Blanks comments but keeps every newline, so offsets still give line numbers. */
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

/** The selector chain around `index`, outermost first, one entry per nesting level. */
function selectorAt(text, index) {
	const stack = [];
	let start = 0;
	for (let i = 0; i < index; i++) {
		const ch = text[i];
		if (ch === '{') { stack.push(text.slice(start, i).trim()); start = i + 1; }
		else if (ch === '}') { stack.pop(); start = i + 1; }
		else if (ch === ';') start = i + 1;
	}
	return stack;
}

/** Splits a selector list at its top-level commas, leaving commas inside :is() and the like alone. */
function splitList(selector) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < selector.length; i++) {
		const ch = selector[i];
		if (ch === '(' || ch === '[') depth++;
		else if (ch === ')' || ch === ']') depth--;
		else if (ch === ',' && depth === 0) { parts.push(selector.slice(start, i)); start = i + 1; }
	}
	return [...parts, selector.slice(start)];
}

/** Teal is allowed only when every selector in the rule's list is a due, focus or selection one. */
function accentSelectorOk(chain) {
	const outer = chain.slice(0, -1).join(' ');
	return splitList(chain.at(-1) ?? '').every((part) => ACCENT_SELECTOR.test(`${outer} ${part}`));
}

function radiusOk(value) {
	const words = value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name) => (RADIUS_TOKENS.includes(name) ? 'TOKEN' : `var(${name})`))
		.split(/[\s/]+/).filter(Boolean);
	return words.every((word) => ['TOKEN', '50%', '0', 'inherit', 'initial', 'unset'].includes(word));
}

export function findProblems(file, text) {
	const lines = text.split('\n');
	const plain = stripComments(text);
	const lineOf = (index) => plain.slice(0, index).split('\n').length;
	const noted = (line, mark) => lines[line - 1]?.includes(mark) || lines[line - 2]?.includes(mark);
	const problems = [];
	for (const match of plain.matchAll(RADIUS)) {
		const line = lineOf(match.index);
		if (!radiusOk(match[2]) && !noted(line, 'free-shape:')) {
			problems.push(`${file}:${line}: ${match[1]} ${match[2].trim()}; use --radius-sm, --radius-card, --radius-pill or 50%`);
		}
	}
	for (const match of plain.matchAll(ACCENT)) {
		const line = lineOf(match.index);
		const declaration = plain.slice(Math.max(plain.lastIndexOf('{', match.index), plain.lastIndexOf(';', match.index)) + 1, match.index);
		if (ACCENT_PROPERTY.test(declaration) || accentSelectorOk(selectorAt(plain, match.index))) continue;
		if (!noted(line, 'brand-accent:')) problems.push(`${file}:${line}: teal outside a due room or focus`);
	}
	for (const match of plain.matchAll(SIDE)) {
		const line = lineOf(match.index);
		if (/^(?:0(?![.\d])|none\b)/.test(match[2].trim()) || noted(line, 'side-line:')) continue;
		problems.push(`${file}:${line}: a bar down one side (${match[1]}); use a label, a fine rule above or below, or space`);
	}
	return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'src/ui/*.css', 'src/ui/**/*.css', ':(exclude)src/ui/components/liquid-glass'], { encoding: 'utf8' })
		.split('\0').filter((file) => file && existsSync(file));
	const problems = [...new Set(files)].flatMap((file) => findProblems(file, readFileSync(file, 'utf8')));
	if (problems.length) {
		console.error(`Shape check failed (use a token, or add a free-shape:, brand-accent: or side-line: comment that says why):\n${problems.map((p) => `  ${p}`).join('\n')}`);
		process.exit(1);
	}
	console.log(`Shape check: ${files.length} stylesheets use the radius tokens, and teal marks only due rooms and focus, and no rule draws a side border.`);
}
