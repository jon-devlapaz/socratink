// The design tokens (DESIGN.md, "The tokens") live in src/ui/tokens.css alone, and every text colour passes WCAG AA.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const ui = new URL('../src/ui/', import.meta.url);
const read = (name) => readFileSync(new URL(name, ui), 'utf8');
const tokens = read('tokens.css');

/** Every declaration in a stylesheet with the selectors and @-rules around it. The last one in a rule needs no semicolon. */
function declarations(css) {
	const found = [];
	const around = [];
	let text = '';
	for (const [part] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/"[^"]*"|'[^']*'|[{};]|[^{};"']+/g)) {
		if (!/^[{};]$/.test(part)) { text += part; continue; }
		const [, name, value] = /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(text) ?? [];
		if (part === '{') around.push(text.trim().replace(/\s+/g, ' '));
		else if (name && around.length) found.push({ around: [...around], name, value });
		if (part === '}') around.pop();
		text = '';
	}
	return found;
}

const ATTRIBUTE = /:not\(\[data-([\w-]+)=["'](\w+)["']\]\)|\[data-([\w-]+)=["'](\w+)["']\]/g;

/** How specific a tokens.css rule is on this screen, or 0 when it does not apply. A rule this cannot read fails the test. */
function applies(selector, screen) {
	const media = /^@media \((.+)\)$/.exec(selector)?.[1];
	if (media === 'prefers-color-scheme: dark') return Number(screen.device === 'dark');
	if (media === 'pointer: coarse') return 0;
	if (/^min-width: [\d.]+rem$/.test(media ?? '')) return Number(screen.width >= Number.parseFloat(media.slice(11)) * 16);
	assert.match(selector.replace(ATTRIBUTE, ''), /^:root$/, `tokens.css has a rule this test cannot read: ${selector}`);
	const attributes = [...selector.matchAll(ATTRIBUTE)];
	return attributes.every(([, no, not, yes, value]) => (no ? screen[no] !== not : screen[yes] === value)) ? 1 + attributes.length : 0;
}

/** The value each token ends up with on a screen, as the browser picks it: the more specific rule, then the later one. */
function cascade(css, { width = 1280, ...rest } = {}) {
	const won = {};
	for (const { around, name, value } of declarations(css)) {
		assert.doesNotMatch(value, /!important/, name);
		const weights = around.map((selector) => applies(selector, { width, ...rest }));
		if (weights.includes(0)) continue;
		const weight = weights.at(-1);
		if (weight >= (won[name]?.weight ?? 0)) won[name] = { weight, value };
	}
	return Object.fromEntries(Object.entries(won).map(([name, { value }]) => [name, value]));
}

/** Every way a learner gets a theme: the device's, or one pinned in Settings against it. */
const everyTheme = (css) => ({
	light: cascade(css), dark: cascade(css, { theme: 'dark' }),
	"the device's dark": cascade(css, { device: 'dark' }), 'light on a dark device': cascade(css, { theme: 'light', device: 'dark' }),
});
const { light, dark } = everyTheme(tokens);
const themes = { light, dark };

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
		const ratio = contrast(hex(all[scheme], text), hex(all[scheme], under));
		if (ratio < 4.5) low.push(`${scheme} ${text} on ${under}: ${ratio.toFixed(2)}`);
	};
	const all = everyTheme(tokens);
	for (const scheme of Object.keys(all)) {
		for (const text of textColours)
			for (const paper of papers) check(scheme, text, paper);
		check(scheme, '--ink-label', '--ink-face');
		check(scheme, '--folder-label', '--folder-back');
		check(scheme, '--google-label', '--google-face');
	}
	assert.deepEqual(low, []);
});

function checkFieldEdge(css) {
	for (const [scheme, theme] of Object.entries(everyTheme(css))) {
		const percent = Number(/^color-mix\(in srgb, var\(--ink\) (\d+)%, transparent\)$/.exec(theme['--edge-strong'])?.[1]) / 100;
		assert.ok(percent > 0, `${scheme} --edge-strong is not a strength of ink: ${theme['--edge-strong']}`);
		for (const paper of papers) {
			const under = hex(theme, paper);
			const ratio = contrast(over(hex(theme, '--ink'), under, percent), under);
			assert.ok(ratio >= 3, `${scheme} --edge-strong on ${paper}: ${ratio.toFixed(2)}`);
		}
	}
}

test("a field's or tick's edge passes 3:1 on every paper", () => {
	checkFieldEdge(tokens);
	for (const dark of [':root[data-theme="dark"] { --edge-strong: transparent; }', '@media (prefers-color-scheme: dark) { :root { --edge-strong: transparent } }'])
		assert.throws(() => checkFieldEdge(`${tokens}\n${dark}\n`), /dark --edge-strong is not a strength of ink: transparent/);
});

/** The border a room's mark ends up with, for the one rule that sets it. */
function markBorder(file, selector) {
	const found = declarations(read(file)).filter(({ around, name }) => name === 'border' && around.length === 1 && around[0].replace(/\s+/g, ' ') === selector);
	assert.equal(found.length, 1, `${file} ${selector}`);
	return /^var\((--line-[\w-]+)\) (\w+) var\((--[\w-]+)\)$/.exec(found[0].value).slice(2);
}

// Simulated guests, 2026-12-26 (S092): the marks of rooms not open yet measured 1.65:1 to 2.29:1. WCAG 1.4.11 asks 3:1.
test("an unopened room's mark takes the 3:1 edge, and an open room's differs by its stroke, not by strength alone", () => {
	assert.deepEqual(markBorder('skill-map.css', '.skill-map-node'), ['dashed', '--edge-strong']);
	assert.deepEqual(markBorder('skill-map.css', "[data-room='fogged'] .skill-map-node"), ['dotted', '--edge-strong']);
	assert.deepEqual(markBorder('skill-map.css', "[data-room='open'] .skill-map-node"), ['solid', '--ink']);
	assert.deepEqual(markBorder('map-rail.css', '.map-strip-pips > span'), ['dashed', '--edge-strong']);
	assert.deepEqual(markBorder('map-rail.css', ".map-strip-pips > [data-room='open']"), ['solid', '--edge-strong']);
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
	if (!/mask/.test(name) && /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|(?<![\w-])(?:black|white)(?![\w-])/i.test(value.replace(/url\([^)]*\)/g, ''))) return 'a raw colour';
	if (name.startsWith('--')) return undefined;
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
	for (const match of bare.matchAll(/(?<=[;{}]\s*)(-{0,2}[a-z][\w-]*)\s*:\s*([^;{}]+)(?=[;}])/g)) {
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
	assert.deepEqual(problems('a.css', '.a {\n\t--mine: #123456;\n\tcolor: var(--mine);\n}\n'), ['a.css:2 a raw colour: --mine: #123456']);
	assert.deepEqual(problems('a.css', '.a {\n\tmargin: 0;\n\tpadding: 27px\n}\n'), ['a.css:3 a raw gap: padding: 27px']);
});

/** Tokens another stylesheet sets again for the whole page, where they would win over tokens.css. */
const reset = (css) => declarations(css).filter(({ around, name }) => name in light && /^(?::root|html)(?:[[:][^\s]*)?$/.test(around.at(-1))).map(({ name }) => name);

test('no other stylesheet sets a token again for the whole page', () => {
	assert.deepEqual(reset(':root[data-theme="dark"] {\n\t--edge-strong: transparent\n}\n.a {\n\t--ink: var(--here);\n}\n'), ['--edge-strong']);
	assert.deepEqual(readdirSync(ui).filter((name) => name.endsWith('.css') && name !== 'tokens.css').flatMap((file) => reset(read(file))), []);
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

const design = readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8');

/** A token's size in px on a screen this wide, worked out as the browser would. */
function pixels(css, name, screen) {
	const theme = cascade(css, screen);
	let sum = theme[name];
	while (/var\(/.test(sum)) sum = sum.replace(/var\((--[\w-]+)\)/g, (_, inner) => theme[inner]);
	sum = sum.replace(/([\d.]+)(rem|px|vw)/g, (_, n, unit) => Number(n) * { rem: 16, px: 1, vw: screen.width / 100 }[unit]).replace(/calc\(/g, '(');
	assert.match(sum, /^(?:max\(|clamp\(|[\d\s.+*(),-])+$/, `${name} is not a size: ${theme[name]}`);
	return Math.round(new Function('max', 'clamp', `return ${sum}`)(Math.max, (low, n, high) => Math.min(Math.max(low, n), high)) * 100) / 100;
}

/** DESIGN.md's space and type tables name every step of those scales once, and its sentences give the rest: `--radius-sm` (6px). */
function checkScales(css, docs) {
	const theme = cascade(css);
	const rows = [...docs.matchAll(/^\| `(--(?:space|text|serif)-[\w-]+)` \| (\d+)px(?:, (\d+)px from tablet)?/gm)];
	const ranged = [...docs.matchAll(/^\| `(--(?:space|text|serif)-[\w-]+)` \| (\d+) to (\d+)px/gm)];
	assert.deepEqual([...rows, ...ranged].map(([, name]) => name).sort(), Object.keys(theme).filter((name) => /^--(?:space|text|serif)-/.test(name)).sort(), 'the steps DESIGN.md lists');
	for (const [, name, phone, tablet] of rows)
		assert.deepEqual([pixels(css, name, { width: 390 }), pixels(css, name, { width: 640 })], [Number(phone), Number(tablet ?? phone)], `${name} on a phone and a tablet`);
	for (const [, name, low, high] of ranged)
		assert.deepEqual([pixels(css, name, { width: 320 }), pixels(css, name, { width: 1920 })], [Number(low), Number(high)], `${name} at its ends`);
	const said = [...docs.matchAll(/`(--[\w-]+)`\s\(([\d.]+)(px|%)?[,)]/g)];
	assert.deepEqual(said.map(([, name]) => name).sort(), ['--column', '--edge', '--edge-firm', '--edge-strong', '--leading-normal', '--leading-reading', '--leading-snug', '--leading-tight', '--radius-card', '--radius-sm', '--rule'], 'the values DESIGN.md gives in a sentence');
	for (const [, name, value, unit = ''] of said)
		assert.equal(theme[name], unit === '%' ? `color-mix(in srgb, var(--ink) ${value}%, transparent)` : value + unit, name);
}

test("DESIGN.md's scales are the ones in tokens.css", () => {
	checkScales(tokens, design);
	assert.throws(() => checkScales(tokens.replace('--space-5: 1.25rem;', '--space-5: 7rem;'), design), /--space-5 on a phone/);
	assert.throws(() => checkScales(tokens.replace('--radius-sm: 6px;', '--radius-sm: 9px;'), design), /--radius-sm/);
});

test('a label stays at 12px or more at every text size setting', () => {
	for (const size of ['small', 'medium', 'big'])
		assert.equal(pixels(tokens, '--text-label', { width: 390, 'type-size': size }), size === 'big' ? 14.64 : 12, size);
	const shrinks = readdirSync(ui).filter((name) => name.endsWith('.css') && name !== 'tokens.css' && /var\(--text-xs\)\s*\*/.test(read(name)));
	assert.deepEqual(shrinks, [], 'a label that scales takes --text-label');
});

/** The colour table has one row for each text colour, with its values and lowest contrast. */
function checkColourTable(docs) {
	const rows = [...docs.matchAll(/^\| `(--[\w-]+)` \| `(#\w+)` \| ([\d.]+) \| `(#\w+)` \| ([\d.]+) \|/gm)];
	assert.equal(rows.length, textColours.length);
	assert.deepEqual(rows.map(([, name]) => name).sort(), [...textColours].sort(), 'the colours DESIGN.md lists');
	for (const [, name, ...said] of rows) {
		const real = Object.values(themes).flatMap((theme) => {
			const lowest = Math.min(...papers.map((paper) => contrast(hex(theme, name), hex(theme, paper))));
			return [hex(theme, name), (Math.floor(lowest * 10) / 10).toFixed(1)];
		});
		assert.deepEqual(said, real, name);
	}
}

test("DESIGN.md's colour table gives the colours and the lowest contrast in tokens.css", () => {
	checkColourTable(design);
	const ink = /^\| `--ink` .*$/m.exec(design)[0];
	assert.throws(() => checkColourTable(design.replace(/^\| `--quiet` .*$/m, () => ink)), /the colours DESIGN\.md lists/);
});
