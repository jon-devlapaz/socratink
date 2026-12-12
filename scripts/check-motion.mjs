// Frequent screens stay calm (phone audit, 2026-12-12): no transition or animation runs over 300ms, no
// animation loops forever, and every stylesheet that moves things has a Reduce Motion rule. A longer or looping
// motion that shows live work (a pulse while listening) stays when a `long-motion:` comment on its line or the
// line above says why.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export const LIMIT_MS = 300;
const DECLARATION = /(?<![\w-])(animation|animation-duration|transition|transition-duration)\s*:\s*([^;{}]+);/g;
const TIME = /(?<![\w.-])(\d*\.?\d+)(ms|s)(?![\w-])/g;
const MOVES = /(?<![\w-])(transform|translate|scale|rotate|all)(?![\w-])/;

/** Splits a value at top-level commas, so `linear(0, 1)` stays whole. */
function segments(value) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < value.length; i++) {
		if (value[i] === '(') depth++;
		else if (value[i] === ')') depth--;
		else if (value[i] === ',' && depth === 0) {
			parts.push(value.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(value.slice(start));
	return parts;
}

const milliseconds = ([, amount, unit]) => Number(amount) * (unit === 's' ? 1000 : 1);
/** The times outside any function: a shorthand's first one is its duration, the second its delay. */
const times = (segment) => [...segment.replace(/\([^()]*\)/g, '').matchAll(TIME)].map(milliseconds);

export function findProblems(file, text) {
	const lines = text.split('\n');
	const problems = [];
	let moves = /@keyframes/.test(text);
	for (const match of text.matchAll(DECLARATION)) {
		const [, property, value] = match;
		const line = text.slice(0, match.index).split('\n').length;
		const explained = /long-motion:/.test(lines[line - 1]) || /long-motion:/.test(lines[line - 2] ?? '');
		if (property.startsWith('transition') && MOVES.test(value)) moves = true;
		if (property.startsWith('animation') && !/^\s*none\b/.test(value)) moves = true;
		if (explained) continue;
		const durations = property.endsWith('-duration')
			? times(value)
			: segments(value).map((segment) => times(segment)[0]).filter((time) => time !== undefined);
		const longest = Math.max(0, ...durations);
		if (longest > LIMIT_MS) problems.push(`${file}:${line}: ${property} runs ${longest}ms; limit ${LIMIT_MS}ms`);
		if (property === 'animation' && /\binfinite\b/.test(value)) problems.push(`${file}:${line}: animation loops forever`);
	}
	if (/transition-property\s*:[^;]*(?<![\w-])(transform|translate|scale|rotate|all)(?![\w-])/.test(text)) moves = true;
	if (moves && !/prefers-reduced-motion/.test(text)) problems.push(`${file}: moves things with no prefers-reduced-motion rule`);
	return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'src/ui/*.css', 'src/ui/**/*.css', ':(exclude)src/ui/components/liquid-glass'], { encoding: 'utf8' })
		.split('\0').filter((file) => file && existsSync(file));
	const problems = [...new Set(files)].flatMap((file) => findProblems(file, readFileSync(file, 'utf8')));
	if (problems.length) {
		console.error(`Motion check failed (shorten it, or add a long-motion: comment that says why it stays):\n${problems.map((p) => `  ${p}`).join('\n')}`);
		process.exit(1);
	}
	console.log(`Motion check: ${files.length} stylesheets within ${LIMIT_MS}ms, with no endless loops.`);
}
