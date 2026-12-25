// The design tokens (DESIGN.md, "The tokens") live in src/ui/tokens.css alone, and every text colour passes WCAG AA.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const ui = new URL('../src/ui/', import.meta.url);
const read = (name) => readFileSync(new URL(name, ui), 'utf8');
const tokens = read('tokens.css');

/** Every `--name: value` in the rule that starts at `opener`. */
function rule(opener) {
	const start = tokens.indexOf(opener);
	assert.notEqual(start, -1, `tokens.css has no rule "${opener}"`);
	const body = tokens.slice(start + opener.length, tokens.indexOf('\n}', start)).replace(/\/\*[\s\S]*?\*\//g, '');
	return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const light = rule('/* Light. */\n:root {');
const themes = { light, dark: { ...light, ...rule(':root[data-theme="dark"] {') } };

/** A token's hex, through any alias. */
function hex(theme, name) {
	const value = theme[name];
	const alias = /^var\((--[\w-]+)\)$/.exec(value ?? '');
	if (alias) return hex(theme, alias[1]);
	assert.match(value ?? '', /^#[0-9a-f]{6}$/, `${name} is not a plain colour: ${value}`);
	return value;
}

function luminance(color) {
	const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255)
		.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
	const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (high + 0.05) / (low + 0.05);
}

/** `percent` of `top` laid over `under`, as color-mix(in srgb, top percent, transparent) paints. */
const over = (top, under, percent) => `#${[1, 3, 5].map((at) => Math.round(parseInt(top.slice(at, at + 2), 16) * percent
	+ parseInt(under.slice(at, at + 2), 16) * (1 - percent)).toString(16).padStart(2, '0')).join('')}`;

const papers = ['--paper', '--paper-2', '--deck-face', '--sheet-face'];
const textColours = ['--ink', '--muted', '--quiet', '--accent', '--tutor-help', '--here', '--cleared', '--goal', '--error'];

test('every text colour passes WCAG AA on every paper, light and dark', () => {
	const low = [];
	const check = (scheme, text, under) => {
		const ratio = contrast(hex(themes[scheme], text), hex(themes[scheme], under));
		if (ratio < 4.5) low.push(`${scheme} ${text} on ${under}: ${ratio.toFixed(2)}`);
	};
	for (const scheme of Object.keys(themes)) {
		for (const text of textColours)
			for (const paper of papers) check(scheme, text, paper);
		check(scheme, '--ink-label', '--ink-face');
		check(scheme, '--folder-label', '--folder-back');
		check(scheme, '--google-label', '--google-face');
	}
	assert.deepEqual(low, []);
});

test("a field's or tick's edge passes 3:1 on every paper", () => {
	const percent = Number(/--edge-strong: color-mix\(in srgb, var\(--ink\) (\d+)%, transparent\)/.exec(tokens)?.[1]) / 100;
	for (const [scheme, theme] of Object.entries(themes))
		for (const paper of papers) {
			const under = hex(theme, paper);
			const ratio = contrast(over(hex(theme, '--ink'), under, percent), under);
			assert.ok(ratio >= 3, `${scheme} --edge-strong on ${paper}: ${ratio.toFixed(2)}`);
		}
});

test('dark is the same list for a pinned theme and for the device', () => {
	const pinned = tokens.split(':root[data-theme="dark"] {')[1].split('\n}')[0];
	const device = tokens.split(':root:not([data-theme="light"]) {')[1].split('\n\t}')[0];
	assert.equal(device.replace(/^\t/gm, ''), pinned);
});

test("the browser's own bar is painted in the paper colours", () => {
	assert.equal(/paperLight = '(#\w+)'/.exec(read('theme.ts'))?.[1], hex(themes.light, '--paper'));
	assert.equal(/paperDark = '(#\w+)'/.exec(read('theme.ts'))?.[1], hex(themes.dark, '--paper'));
	for (const page of readdirSync(ui).filter((name) => name.endsWith('.html')))
		assert.ok(read(page).includes(`dark ? '${hex(themes.dark, '--paper')}' : '${hex(themes.light, '--paper')}'`), page);
});

const SPACE = /^(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?$/;
const LENGTH = /(?<![\w.-])(\d*\.?\d+)(rem|px)\b/g;
/** A nudge of 3px or less lines ink up by eye; anything more is a gap, and a gap comes from the scale. */
const nudge = (value) => [...value.matchAll(LENGTH)].every(([, n, unit]) => Number(n) * (unit === 'rem' ? 16 : 1) <= 3.2);

/** What a declaration sets by hand that a token should set, or undefined. */
function offScale(name, value) {
	if (name.startsWith('--')) return undefined;
	if (!/mask/.test(name) && /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|(?<![\w-])(?:black|white)(?![\w-])/i.test(value.replace(/url\([^)]*\)/g, ''))) return 'a raw colour';
	if (name === 'font-size' && /\d(?:rem|px)/.test(value) && !value.startsWith('max(16px,')) return 'a raw text size';
	if (name === 'font' && /\d(?:rem|px)/.test(value.split('/')[0])) return 'a raw text size';
	if (name === 'line-height' && /\d/.test(value) && value !== '1' && value !== '0') return 'a raw line height';
	if (name === 'font' && /\/\s*(?!1 )[\d.]/.test(value)) return 'a raw line height';
	if (SPACE.test(name) && !nudge(value)) return 'a raw gap';
	if (/^(?:border|outline)(?:-(?:top|bottom|block|inline)(?:-(?:start|end))?)?$/.test(name) && /\d(?:px|rem)/.test(value)) return 'a raw line width';
	/* A second sheet's hard edge has no blur. A soft shadow does, and comes from a token. */
	if (name === 'box-shadow' && value.split(/,(?![^(]*\))/).some((layer) => {
		const lengths = layer.replace(/\bvar\([^)]*\)|inset/g, '').trim().split(/\s+/);
		return Number.parseFloat(lengths[2] ?? '0') > 0;
	})) return 'a raw shadow';
	return undefined;
}

/** Every hand-set value in a stylesheet. An `off-scale:` comment on the line or the one above keeps one, and says why. */
function problems(file, text) {
	const lines = text.split('\n');
	const kept = (at) => /off-scale:/.test(lines[at] ?? '') || /off-scale:/.test(lines[at - 1] ?? '');
	const bare = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
	const lineOf = (index) => bare.slice(0, index).split('\n').length - 1;
	const found = [];
	for (const match of bare.matchAll(/(?<=[;{}]\s*)(-{0,2}[a-z][\w-]*)\s*:\s*([^;{}]+)(?=;)/g)) {
		const what = offScale(match[1], match[2].trim());
		if (what && !kept(lineOf(match.index))) found.push(`${file}:${lineOf(match.index) + 1} ${what}: ${match[1]}: ${match[2].trim().replace(/\s+/g, ' ')}`);
	}
	for (const match of bare.matchAll(/@media[^{]*/g))
		for (const [query] of match[0].matchAll(/(?:min|max)-width:[^)]*/g))
			if (!['min-width: 40rem', 'min-width: 70rem', 'max-width: 39.99rem', 'max-width: 69.99rem'].includes(query) && !kept(lineOf(match.index)))
				found.push(`${file}:${lineOf(match.index) + 1} a breakpoint of its own: ${query}`);
	return found;
}

test('it names each kind of hand-set value, and an off-scale: comment keeps one', () => {
	const bad = '.a {\n\tcolor: #333;\n\tfont-size: 13px;\n\tline-height: 1.4;\n\tpadding: 7px 0;\n\tborder: 1px solid var(--rule);\n\tbox-shadow: 0 2px 9px var(--edge);\n}\n@media (max-width: 500px) {\n}\n';
	assert.deepEqual(problems('a.css', bad).map((line) => /\d (a [^:]+):/.exec(line)?.[1]),
		['a raw colour', 'a raw text size', 'a raw line height', 'a raw gap', 'a raw line width', 'a raw shadow', 'a breakpoint of its own']);
	assert.deepEqual(problems('a.css', '.a {\n\t/* off-scale: the drawing. */\n\tpadding: 7px;\n\tmargin: 2px 0 var(--space-2);\n\tbox-shadow: 0 4px 0 -1px var(--paper-2);\n}\n'), []);
});

test('no stylesheet but tokens.css sets a colour, text size, line height, gap, line, shadow or breakpoint by hand', () => {
	const files = readdirSync(ui).filter((name) => name.endsWith('.css') && !['tokens.css', 'components.css'].includes(name));
	assert.deepEqual(files.flatMap((file) => problems(file, read(file))), []);
});

test('every token named in a stylesheet exists, and every token is used', () => {
	const files = readdirSync(ui, { recursive: true }).filter((name) => /\.(?:css|tsx?|html)$/.test(name));
	const text = files.map(read).join('\n');
	const scale = new Set([...tokens.matchAll(/^\t+(--(?:space|text|serif|leading|tracking|radius|line|edge|shadow|gutter|page|column|tap|cloth)[\w-]*):/gm)].map(([, name]) => name));
	const used = new Set([...text.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name));
	const set = new Set([...text.matchAll(/(--[\w-]+)['"]?\s*:/g)].map(([, name]) => name));
	assert.deepEqual([...scale].filter((name) => !used.has(name) && !name.startsWith('--cloth')), [], 'unused tokens');
	assert.deepEqual([...used].filter((name) => /^--(?:space|text|serif|leading|tracking|radius|line|edge|shadow)-/.test(name) && !set.has(name)), [], 'unknown tokens');
});

test("DESIGN.md's colour table gives the colours and the lowest contrast in tokens.css", () => {
	const rows = [...readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8')
		.matchAll(/^\| `(--[\w-]+)` \| `(#\w+)` \| ([\d.]+) \| `(#\w+)` \| ([\d.]+) \|/gm)];
	assert.equal(rows.length, textColours.length);
	for (const [, name, ...said] of rows) {
		const real = Object.values(themes).flatMap((theme) => {
			const lowest = Math.min(...papers.map((paper) => contrast(hex(theme, name), hex(theme, paper))));
			return [hex(theme, name), (Math.floor(lowest * 10) / 10).toFixed(1)];
		});
		assert.deepEqual(said, real, name);
	}
});
