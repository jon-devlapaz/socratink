// Rules about what a learner sees and touches: see scripts/check-guards.mjs.
import { css, everyRule, named, nodes, plainCss, sheet, split, spread, styles, subject, ui, walk, words } from './helpers.mjs';

const lines = (find) => ({ text }) => sheet(text).filter(find).map(({ selector, at }) => ({ at, what: selector }));

const MOVES = /(?<![\w-])(?:transform|translate|scale|rotate|all|top|right|bottom|left|inset|(?:padding|margin)(?:-\w+)*|(?:max-|min-)?(?:height|width))(?![\w-])/;
const CONTROL = /button|(?:-|^\.)(?:btn|key|toggle|close|stop|trigger|action|send)(?![\w-])/;
const px = (value, unit) => Number(value) * (unit === 'rem' ? 16 : 1);

/** The element a selector styles: its last part. */
const last = (selector) => selector.split(/\s*[\s>+~]\s*(?![^(]*\))/).at(-1);
/** A class, an id, or a key's kind: buttons.css draws every key from its Button variant, `[data-variant='ink']`. */
const names = (selector) => selector.match(/[.#][\w-]+|\[data-variant=['"]?[\w-]+['"]?\]/g) ?? [];
const hits = (selector, name) => new RegExp(`${name.replace(/[.#[\]'"]/g, '\\$&')}(?![\\w-])`).test(selector);
/** A control and the plainer class it is a kind of: `.paper-key-primary` gives itself and `.paper-key`. */
const kinds = (name) => name.split('-').map((_, index, words) => words.slice(0, index + 1).join('-')).filter((each) => each === name || each.includes('-'));
const calm = ({ around }) => /prefers-reduced-motion/.test(around);
const each = (test) => ({ text }) => everyRule(new Map([['src/ui/one.css', text]])).filter(test).map(({ selector, at }) => ({ at, what: selector }));

export const rules = {
	'mouse-only-words': {
		on: styles,
		find: lines(({ around, selector, body }) => /:hover/.test(selector) && !/::/.test(selector) && /(?:opacity\s*:\s*1|visibility\s*:\s*visible)\s*(?:;|$)/.test(body) && !/any-hover:\s*hover/.test(around)),
		stops: 'on a laptop with a touch screen the hidden brand name does not come back under the mouse',
		fix: 'Put what only a pointer brings back in @media (any-hover: hover): `hover: hover` asks about the main input alone.',
	},
	'small-press': {
		on: styles,
		find: ({ text }) => sheet(text).flatMap(({ selector, body, at, around }) => split(selector).flatMap(spread)
			.filter((each) => CONTROL.test(subject(each).filter((name) => !/^::|^\[/.test(name)).join('')) && !/::/.test(each) && !/pointer:\s*fine/.test(around)
				&& [...body.matchAll(/(?<![\w-])(?:min-)?(?:height|width)\s*:\s*([\d.]+)(px|rem)/g)].some(([, n, unit]) => px(n, unit) > 2 && px(n, unit) < 44))
			.slice(0, 1).map((what) => ({ at, what }))),
		stops: 'the microphone and Send are 30px across, hard to hit with a thumb (#116)',
		fix: 'Size it with var(--tap), var(--key-h) or var(--key-h-sm), which are 44px under a finger.',
	},
	'field-hides-lines': {
		on: styles,
		find: lines(({ body }) => /(?<![\w-])resize\s*:\s*none/.test(body) && !/field-sizing\s*:\s*content/.test(body)),
		stops: 'a long answer is written in a two-line box, with its first lines out of sight (#194)',
		fix: 'Add field-sizing: content and a max-height, so the box grows with the words.',
	},
	'empty-line-takes-room': {
		on: styles,
		find: lines(({ selector, body }) => split(selector).some((each) => /(?:error|notice|status|warning|problem)(?![\w-])/.test(subject(each).filter((name) => !/^::/.test(name)).join('')) && !/::|:not\(:empty\)|\[data-/.test(each))
			&& /(?<![\w-])(?:min-)?height\s*:\s*[\d.]+(?:em|lh|rem|px)/.test(body)),
		stops: 'an error line with no error in it keeps its height, and Submit floats away from the choices',
		fix: 'Let the line be as tall as its words, with `:empty { display: none }`.',
	},
	'opens-what': {
		on: ui,
		find: nodes((node) => {
			if (node.type !== 'JSXOpeningElement') return false;
			const attributes = node.attributes.map((each) => each.name?.name);
			return attributes.includes('aria-expanded') && !attributes.some((name) => name === undefined || /^aria-(?:controls|haspopup)$/.test(name));
		}),
		stops: 'a screen reader says "collapsed" and not what the button opens (Earlier steps)',
		fix: 'Add aria-controls with the id of what it opens.',
	},
	'half-empty-panel': {
		on: styles,
		find: each(({ body }) => /(?<![\w-])min-(?:height|block-size)\s*:[^;]*(?<![\w.])\d{1,2}(?:\.\d+)?[dsl]?vh/.test(body)),
		stops: 'the open menu keeps half a screen empty under its buttons, and reads as a page still loading (#389)',
		fix: 'Let the content set the height. Only a whole page takes 100dvh.',
	},
	'faint-underline': {
		on: styles,
		find: each(({ body }) => /text-decoration(?:-color)?\s*:[^;]*var\(--(?:rule|edge)\)/.test(body)),
		stops: 'the assigned reading does not look like a link, because its underline has the colour of a hairline (#682)',
		fix: 'Use --pencil-line, --accent or currentColor. --rule and --edge are for decoration.',
	},
	'ragged-words': {
		on: styles,
		find: ({ text }) => {
			const all = everyRule(new Map([['src/ui/one.css', text]]));
			return all.filter(({ selector, body }) => /text-align\s*:\s*(?:right|end)/.test(body)
				&& !all.some((each) => each.selector.startsWith(`${selector} `) && /text-align\s*:\s*(?:left|start)/.test(each.body))).map(({ selector, at }) => ({ at, what: selector }));
		},
		stops: 'a long answer has a ragged left edge, and pasted code loses its indent (#566)',
		fix: 'Move the block with margin-inline-start: auto, and keep its words text-align: left.',
	},
	'name-nobody-hears': {
		on: ui,
		find: nodes((node) => {
			if (node.type !== 'JSXOpeningElement' || !/^(?:div|span|p)$/.test(node.name.name ?? '')) return false;
			const names = node.attributes.map((each) => (each.type === 'JSXSpreadAttribute' ? 'role' : each.name.name));
			return names.some((name) => /^aria-label(?:ledby)?$/.test(name)) && !names.includes('role');
		}),
		stops: 'a screen reader skips the name of a plain div, so nobody hears that a reply is on its way',
		fix: 'Give the element a role (status, group, img), or put the words in it.',
	},
	'random-screen': {
		on: ui,
		find: words(/\bMath\.random\(/g),
		stops: 'the wait shows a random joke word that says nothing true, and a picture starts bent and off centre',
		fix: 'Show what is true now, and start from a fixed value. For an id use src/ui/client/random-id.ts.',
	},
	// ---- Words on the screen
	'wait-says-little': {
		on: ui,
		find: nodes((node) => {
			const label = node.type === 'JSXText' || (node.type === 'Literal' && typeof node.value === 'string') ? node.value.trim() : '';
			// A bare "Opening…" is fine on the key that was pressed. "Loading…" alone never says what is coming.
			return /^(?:Loading|Please wait)(?:…|\.{3})?$/.test(label) || /^(?:Loading|Opening|Checking) [^.…]+$/.test(label);
		}),
		stops: 'the learner reads "Loading…" and not what is loading, or "Opening the check" as a finished fact while it still opens (#524)',
		fix: 'Name what is on its way and end with one "…": "Loading your maps…".',
	},
	'time-in-own-words': {
		on: (file) => ui(file) && file !== 'src/ui/history.tsx',
		find: nodes((node, parents, text) => (node.type === 'CallExpression' && /^toLocale(?:Date|Time)String$/.test(node.callee.property?.name ?? ''))
			|| (node.type === 'MemberExpression' && text.slice(node.start, node.end) === 'Intl.DateTimeFormat')),
		stops: 'one check time reads "tomorrow at 8 PM" on Home and "Fri, Dec 18" on the map (#579)',
		fix: 'Use checkTimeWords (src/learning/skill-map-view.ts) for a check, or usedLabel (src/ui/history.tsx) for something that has happened.',
	},
};

export const treeRules = {
	'motion-not-reduced': {
		find: (files) => {
			const css = [...files].filter(([file]) => styles(file)).map(([file, text]) => ({ file, all: sheet(text) }));
			const everything = css.map(({ file }) => plainCss(files.get(file))).join('\n');
			const moving = new Set([...everything.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)].filter((match) => MOVES.test(match[2])).map((match) => match[1]));
			const kinds = { animation: (body) => [...body.matchAll(/(?<![\w-])animation(?:-name)?\s*:([^;]*)/g)].some((match) => match[1].split(/[\s,]+/).some((name) => moving.has(name))),
				transition: (body) => [...body.matchAll(/(?<![\w-])transition(?:-property)?\s*:([^;]*)/g)].some((match) => MOVES.test(match[1])) };
			const parts = ({ selector }) => split(selector).flatMap(spread);
			const reduced = css.flatMap(({ all }) => all).filter(({ around }) => /prefers-reduced-motion:\s*reduce/.test(around))
				.flatMap((rule) => parts(rule).map((part) => ({ names: subject(part), all: named(part), body: rule.body })));
			/** A quiet rule counts for an element when it asks for nothing the moving rule does not already say. */
			const quiet = (part, kind) => reduced.some((each) => each.names.length && each.names.every((name) => subject(part).includes(name)) && each.all.every((name) => named(part).includes(name)) && new RegExp(`(?<![\\w-])${kind}`).test(each.body));
			return css.flatMap(({ file, all }) => all.filter(({ around }) => !/prefers-reduced-motion|@keyframes|view-transition/.test(around)).flatMap((rule) => Object.entries(kinds)
				.filter(([, moves]) => moves(rule.body)).flatMap(([kind]) => parts(rule).filter((part) => !quiet(part, kind)).map((part) => ({ file, what: `${part} (${kind})` })))));
		},
		stops: 'things still slide and pulse for a learner who asked for less motion: the check only asked each file for some rule (#202)',
		fix: 'Name the same element in the file\'s prefers-reduced-motion block, with `transition: none` or `animation: none`.',
	},
	'home-bar-lost': {
		find: (files) => {
			const css = [...files].filter(([file]) => styles(file)).map(([file, text]) => ({ file, all: sheet(text) }));
			const every = css.flatMap(({ all }) => all);
			const tokens = new Map(every.flatMap(({ body }) => [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((match) => [match[1], match[2]])));
			// The message box stands at the foot of the screen and keeps clear of the bar itself, so its height counts.
			const clear = (value, depth = 0) => /safe-area-inset-bottom|--dock-closed/.test(value) || (depth < 5 && [...value.matchAll(/var\((--[\w-]+)/g)].some(([, name]) => clear(tokens.get(name) ?? '', depth + 1)));
			const foot = (body) => [...body.matchAll(/(?<![\w-])(padding|padding-block|padding-bottom|padding-block-end)\s*:\s*([^;]+)/g)].map(([, name, value]) => {
				const sides = split(value.trim().replace(/\s+/g, ' '), ' ');
				return name === 'padding' ? sides[2] ?? sides[0] : name === 'padding-block' ? sides[1] ?? sides[0] : value;
			}).at(-1);
			const parts = (selector) => split(selector).flatMap(spread);
			const edge = new Set(every.filter(({ body }) => /(?<![\w-])padding[\w-]*\s*:[^;]*safe-area-inset/.test(body)).flatMap(({ selector }) => parts(selector).map((part) => subject(part).join(''))));
			return css.flatMap(({ file, all }) => all.filter(({ body }) => foot(body) !== undefined && !clear(foot(body)) && !/^0(?:px)?$/.test(foot(body).trim()))
				.flatMap(({ selector }) => parts(selector).filter((part) => edge.has(subject(part).join(''))).slice(0, 1).map((what) => ({ file, what }))));
		},
		stops: 'the foot of a question card sits under an iPhone\'s home bar, because one rule for a box that reaches the screen\'s edge forgot it (#188)',
		fix: 'Use max(<the space>, env(safe-area-inset-bottom)) in every rule that sets this box\'s bottom padding.',
	},
	'class-nobody-sets': {
		find: (files) => {
			const code = [...files].filter(([file]) => /^src\/.*\.(?:[jt]sx?|html)$/.test(file)).map(([, text]) => text.replace(/<template[\s\S]*?<\/template>/g, '')).join('\n');
			return [...files].filter(([file]) => styles(file)).flatMap(([file, text]) => [...new Set(sheet(text).filter(({ selector }) => !/::view-transition/.test(selector)).flatMap(({ selector }) => selector.match(/\.[a-z][\w-]*/g) ?? []))]
				.filter((name) => !code.includes(name.slice(1))).map((what) => ({ file, what })));
		},
		stops: 'the glow that invites a first message never shows, because the class it waits for is no longer on any page',
		fix: 'Point the rule at a class the page has, or delete it.',
	},
	'stock-button': {
		find: (files, programs) => {
			const css = [...files].filter(([file]) => styles(file)).flatMap(([, text]) => sheet(text));
			const tall = css.filter(({ body }) => /(?<![\w-])(?:min-)?height\s*:|(?<![\w-])padding(?:-block)?\s*:/.test(body)).flatMap(({ selector }) => split(selector).flatMap(spread));
			const shaped = new Set(tall.flatMap(subject));
			/** Classes whose own rules give every button or link inside them its shape: `.menu-orbs button`. */
			const holders = new Set(tall.filter((part) => /(?:^|[\s>])(?:a|button)(?:[:[]|$)/.test(part)).flatMap((part) => part.match(/[.#][\w-]+/g) ?? []));
			return [...files].filter(([file]) => ui(file) && !file.startsWith('src/ui/components/')).flatMap(([file, text]) => {
				const found = [];
				const names = (element) => element.attributes.filter((each) => /^(?:id|className)$/.test(each.name?.name) && each.value).flatMap((each) => (text.slice(each.value.start, each.value.end).match(/[\w-]+/g) ?? [])
					.map((name) => `${each.name.name === 'id' ? '#' : '.'}${name}`));
				const walk = (node, around) => {
					if (!node || typeof node !== 'object') return;
					const inside = node.type === 'JSXElement' ? [...around, ...names(node.openingElement)] : around;
					// A key names its kind in its variant (ink, the default, tint or text), which buttons.css draws; a link is a word.
					const open = node.type === 'JSXElement' ? text.slice(node.openingElement.start, node.openingElement.end) : '';
					if (node.type === 'JSXElement' && node.openingElement.name.name === 'Button' && /\bvariant=(?:"ghost"|\{)/.test(open) && !/\bvariant=\{[^}]*'(?:ink|tint|text)'/.test(open)
						&& !names(node.openingElement).some((name) => shaped.has(name)) && !around.some((name) => holders.has(name))) found.push({ file, what: text.slice(node.openingElement.start, node.openingElement.end) });
					for (const key in node) if (typeof node[key] === 'object') walk(node[key], inside);
				};
				walk(programs(file, text), []);
				return found;
			});
		},
		stops: 'the map\'s Back and Try again show as stock buttons, square and 36px high (#335)',
		fix: 'Give it a key variant (ink, tint or text), or, for a bare control, a class whose own rules give it a shape.',
	},
	'press-shows-nothing': {
		find: (files) => {
			const all = everyRule(files);
			const pressed = all.filter((rule) => /:active/.test(rule.selector) && !calm(rule)).map(({ selector }) => selector).join('\n');
			return all.filter(({ selector, body }) => /cursor\s*:\s*pointer/.test(body) && names(last(selector)).length
				&& !names(last(selector)).some((name) => hits(pressed, name))).map(({ file, selector }) => ({ file, what: selector }));
		},
		stops: 'a row, choice or key gives no sign when it is tapped, because the tap highlight is off everywhere (#516)',
		fix: 'Give it an :active rule: a tint, or 1px down.',
	},
	'moves-when-calm': {
		find: (files) => {
			const all = everyRule(files);
			const still = all.filter(calm).map(({ selector }) => selector).join('\n');
			return all.filter((rule) => !calm(rule)).filter(({ selector, body }) => /:active/.test(selector)
				&& /(?<![\w-])(?:translate|scale|rotate|transform)\s*:\s*(?!none)/.test(body) && !names(selector).flatMap(kinds).some((name) => hits(still, name))).map(({ file, selector }) => ({ file, what: selector }));
		},
		stops: 'with reduced motion on, some keys still move when pressed (#409)',
		fix: 'Name the control in the prefers-reduced-motion block too, with translate, scale or transform: none.',
	},
	'clipped-mark': {
		find: (files) => {
			const all = everyRule(files);
			const clamped = new Set(all.filter(({ body }) => /line-clamp\s*:\s*\d/.test(body)).flatMap(({ selector }) => names(last(selector)).slice(0, 1)));
			return all.filter(({ selector, body }) => /text-decoration(?:-line)?\s*:[^;]*underline/.test(body) && names(last(selector)).some((name) => clamped.has(name))).map(({ file, selector }) => ({ file, what: selector }));
		},
		stops: 'a chosen room with a two-line name shows no mark, because the line clamp cuts its underline off (#525)',
		fix: 'Draw the mark as a border on the clamped words, or underline words that are not clamped.',
	},
	'field-zooms': {
		find: (files) => {
			const fields = [...files].filter(([file]) => /^src\/ui\/.*\.(?:tsx|html)$/.test(file)).flatMap(([, text]) => [...text.matchAll(/<(?:input|textarea|Textarea|Input)\b[^>]*/g)].map(([tag]) => tag))
				.filter((tag) => !/type=["'](?:checkbox|radio|hidden|file|submit)/.test(tag));
			const typed = new Set(fields.flatMap((tag) => [...tag.matchAll(/\b(id|class(?:Name)?)=["']([\w -]+)["']/g)]
				.flatMap(([, kind, value]) => value.split(' ').map((name) => (kind === 'id' ? '#' : '.') + name))));
			// Plain `input` and `[data-slot]` rules are the reset every field starts from.
			return everyRule(files).filter(({ selector, body }) => {
				const field = last(selector);
				if (/::/.test(field) || /^(?:input|textarea)(?:\[[^\]]*\])*$/.test(selector)) return false;
				if (!/^(?:input|textarea)\b(?!.*(?:radio|checkbox))/.test(field) && !names(field).some((name) => typed.has(name))) return false;
				const size = [...body.matchAll(/(?<![\w-])font(?:-size)?\s*:([^;]*)/g)].at(-1)?.[1] ?? '';
				return /inherit|\dem\b|--type-scale|--text-(?:xs|sm|label)\b/.test(size) && !/max\(\s*(?:16px|1rem|var\(--text-(?:base|reading)\))/.test(size);
			}).map(({ file, selector }) => ({ file, what: selector }));
		},
		stops: 'an iPhone zooms the page when a learner taps a field whose words are under 16px, and they must pinch back out (#516)',
		fix: 'Give the field font-size: max(16px, ...) or var(--text-base).',
	},
};

const C = 'src/ui/a.css';
const U = 'src/ui/a.tsx';
/** [file, the code that broke, its fix]: what scripts/check-guards.test.mjs runs each rule on. */
export const past = {
	'mouse-only-words': [[C, '@media (hover: hover) and (pointer: fine) { .brand-lockup:hover .brand-name { opacity: 1; } }', '@media (any-hover: hover) and (any-pointer: fine) { .brand-lockup:hover .brand-name { opacity: 1; } }']],
	'small-press': [
		[C, '.dictation-toggle { width: 30px; height: 30px; }', '.dictation-toggle { width: 44px; height: 44px; }'],
		[C, ".composer-send button[type='submit'] { width: 2rem; height: 2rem; }", ".composer-send button[type='submit'] { width: var(--tap); height: var(--tap); }"],
	],
	'field-hides-lines': [[C, '#message { min-height: 4.6rem; resize: none; }', '#message { min-height: 4.6rem; field-sizing: content; max-height: 18rem; resize: none; }']],
	'empty-line-takes-room': [[C, '.questionnaire-error { min-height: 1.2em; }', '.questionnaire-error:empty { display: none; }']],
	'opens-what': [[U, 'const key = <button id="trail-toggle" aria-expanded="false">Earlier steps</button>;', 'const key = <button id="trail-toggle" aria-expanded="false" aria-controls="messages">Earlier steps</button>;']],
	'half-empty-panel': [[C, '.menu-panel { min-height: min(52dvh, 28rem); }', '.menu-panel { min-height: 0; }']],
	'faint-underline': [[C, '.reading a { text-decoration-color: var(--rule); }', '.reading a { text-decoration-color: var(--pencil-line); }']],
	'ragged-words': [[C, '.turn.you { text-align: right; }', '.turn.you { text-align: right; } .turn.you > p { margin-inline-start: auto; text-align: left; }']],
	'name-nobody-hears': [[U, 'const wait = <div className="turn pending" aria-live="polite" aria-label="Waiting for a reply" />;', 'const wait = <div className="turn pending" role="status" aria-live="polite" aria-label="Waiting for Socratink" />;']],
	'random-screen': [
		['src/ui/pending-words.ts', 'let index = Math.floor(Math.random() * pendingWords.length);', "label.textContent = 'Waiting for Socratink';"],
		['src/ui/effects/a.ts', 'const uniforms = { uTime: { value: Math.random() * 10 } };', 'const uniforms = { uTime: { value: 0 } };'],
	],
	'wait-says-little': [
		['src/ui/map-switcher.tsx', 'const line = <p role="status">Loading…</p>;', 'const line = <p role="status">Loading your maps…</p>;'],
		['src/ui/home-desk.tsx', "const line = opening ? 'Opening the check' : ready;", "const line = opening ? 'Opening the check…' : ready;"],
	],
	'time-in-own-words': [
		['src/ui/skill-map.tsx', "const label = `today at ${next.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;", 'const label = checkTimeWords(at, Date.now());'],
		['src/ui/skill-map.tsx', "const label = next.toLocaleDateString(undefined, { weekday: 'short' });", 'const label = checkTimeWords(at, Date.now());'],
	],
};
export const pastTrees = {
	'motion-not-reduced': [
		{ [C]: '.dock, .stage { transition-property: transform; } @media (prefers-reduced-motion: reduce) { .active-node { transition: none; } }' },
		{ [C]: '.dock, .stage { transition-property: transform; } @media (prefers-reduced-motion: reduce) { .dock, .stage, .active-node { transition: none; } }' },
	],
	'home-bar-lost': [
		{ [C]: '.stage { padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom); } body.questionnaire-active .stage { padding-bottom: 1.5rem; }' },
		{ [C]: '.stage { padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom); } body.questionnaire-active .stage { padding-bottom: max(1.5rem, env(safe-area-inset-bottom)); }' },
	],
	'class-nobody-sets': [
		{ [C]: 'body:has(.starter-state) .composer-shell { opacity: 1; }', 'src/ui/index.html': '<body><template id="starter-template"><p class="starter-state"></p></template></body>' },
		{ [C]: 'body.conversation-empty .composer-shell { opacity: 1; }', 'src/ui/index.html': '<body class="conversation-empty"><div class="composer-shell"></div></body>' },
	],
	'stock-button': [
		{ [C]: '#history-close { height: var(--key-h); }', [U]: 'const close = <Button id="skill-map-close" variant="ghost">Back to conversation</Button>;' },
		{ [C]: '#history-close { height: var(--key-h); }', [U]: 'const close = <Button id="skill-map-close" variant="tint">Back to conversation</Button>;' },
	],
	'press-shows-nothing': [{ [C]: '.row { cursor: pointer; }' }, { [C]: '.row { cursor: pointer; } .row:active:enabled { background: var(--wash); }' }],
	'moves-when-calm': [
		{ [C]: ':is(.key, .maps-action):active { scale: 0.97; } @media (prefers-reduced-motion: reduce) { .key:active { scale: none; } }' },
		{ [C]: ':is(.key, .maps-action):active { scale: 0.97; } @media (prefers-reduced-motion: reduce) { :is(.key, .maps-action):active { scale: none; } }' },
	],
	'clipped-mark': [
		{ [C]: '.name { -webkit-line-clamp: 2; overflow: hidden; } [aria-pressed="true"] .name { text-decoration: underline 2px var(--ink); }' },
		{ [C]: '.name { -webkit-line-clamp: 2; overflow: hidden; } [aria-pressed="true"] .name { border-bottom: 2px solid var(--ink); }' },
	],
	'field-zooms': [
		{ 'src/ui/a.tsx': 'const field = <input className="maps-name" />;', [C]: '.maps-name { font: inherit; }' },
		{ 'src/ui/a.tsx': 'const field = <input className="maps-name" />;', [C]: '.maps-name { font: inherit; font-size: max(16px, 1em); } .maps-name:focus { font-size: max(var(--text-reading), 1em); }' },
	],
};
