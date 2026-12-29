import assert from 'node:assert/strict';
import test, { describe, it } from 'node:test';
import { spawnSync } from 'node:child_process';
import { compactMarkdownText, isTutorSkillMap, parseInline, parseMarkdownBlocks, safeHref, splitQuestion } from '../src/ui/chat-markdown-parse.ts';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { Markdown, OpenSkillMap } from '../src/ui/chat-markdown.tsx';

// Failures: malformed block detection makes no progress; copy buttons cancel
// each other's reset; an unresolved clipboard write outlives its rendered turn.
test('malformed table-like text terminates and remains readable', () => {
	const moduleUrl = new URL('../src/ui/chat-markdown-parse.ts', import.meta.url).href;
	const source = '| a |\n| --- | --- |';
	const result = spawnSync(process.execPath, ['--input-type=module', '-e',
		`import { parseMarkdownBlocks } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(parseMarkdownBlocks(${JSON.stringify(source)})));`,
	], { encoding: 'utf8', timeout: 1500 });
	assert.equal(result.error, undefined, 'parsing must finish without timing out');
	assert.equal(result.status, 0, result.stderr);
	assert.deepEqual(JSON.parse(result.stdout), [{ type: 'paragraph', text: source }]);
});

test('each code copy control resets independently', async () => {
	await withRenderer(async ({ renderer, timers }) => {
		renderer.update('```js\none\n```\n\n```js\ntwo\n```');
		const buttons = copyButtons(renderer);
		await act(async () => buttons[0].click());
		await act(async () => buttons[1].click());
		assert.deepEqual(buttons.map(button => button.textContent), ['Copied', 'Copied']);
		await act(() => { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } });
		assert.deepEqual(buttons.map(button => button.textContent), ['Copy', 'Copy']);
	});
});

test('repeated copies reset once and destroyed renderers clear pending resets', async () => {
	await withRenderer(async ({ renderer, timers }) => {
		renderer.update('```\none\n```');
		const [button] = copyButtons(renderer);
		await act(async () => button.click());
		await act(async () => button.click());
		assert.equal(timers.size, 1);
		renderer.destroy();
		assert.equal(timers.size, 0);
	});
});

for (const end of ['destroy', 'update']) {
	test(`a clipboard write resolved after ${end} cannot schedule a stale reset`, async () => {
		let resolveWrite;
		await withRenderer(async ({ renderer, timers }) => {
			renderer.update('```\none\n```');
			const [button] = copyButtons(renderer);
			await act(async () => button.click());
			if (end === 'update') renderer.update('New turn');
			else renderer.destroy();
			await act(async () => resolveWrite());
			assert.equal(timers.size, 0);
			assert.equal(button.textContent, 'Copy');
		}, () => new Promise(resolve => { resolveWrite = resolve; }));
	});
}

test('a rejected clipboard write says the copy failed, then offers Copy again', async () => {
	await withRenderer(async ({ renderer, timers }) => {
		renderer.update('```\none\n```');
		const [button] = copyButtons(renderer);
		await act(async () => button.click());
		// A learner who pastes nothing should know why (#316), and is never told it was copied.
		assert.equal(button.textContent, 'Copy failed');
		assert.equal(button.getAttribute('aria-label'), 'Copy failed. Select the code to copy it by hand.');
		assert.equal(timers.size, 1);
		act(() => [...timers.values()][0]());
		assert.equal(button.textContent, 'Copy');
		assert.equal(button.getAttribute('aria-label'), 'Copy code');
	}, () => Promise.reject(new Error('Clipboard unavailable')));
});

test('an ordered list keeps its first step number', () => {
	assert.match(renderToStaticMarkup(createElement(Markdown, { text: '4. Add the base case.\n5. Call it again.' })), /<ol start="4">/);
	assert.match(renderToStaticMarkup(createElement(Markdown, { text: '1. one\n2. two' })), /<ol>/);
});

function copyButtons(renderer) {
	return [...renderer.element.querySelectorAll('button[aria-label="Copy code"]')];
}

async function withRenderer(run, writeText = async () => {}) {
	const dom = new JSDOM('<div id="root"></div>');
	const { window } = dom;
	const timers = new Map();
	let nextTimer = 0;
	window.setTimeout = callback => { timers.set(++nextTimer, callback); return nextTimer; };
	window.clearTimeout = id => timers.delete(id);
	const replacements = { window, document: window.document, navigator: { clipboard: { writeText } }, IS_REACT_ACT_ENVIRONMENT: true };
	const descriptors = new Map(Object.keys(replacements).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	for (const [key, value] of Object.entries(replacements)) Object.defineProperty(globalThis, key, { configurable: true, value });
	const element = window.document.querySelector('#root');
	const root = createRoot(element);
	let mounted = true;
	const renderer = {
		element,
		update(text, openMap) { act(() => root.render(createElement(OpenSkillMap.Provider, { value: openMap }, createElement(Markdown, { text })))); },
		destroy() {
			if (mounted) act(() => root.unmount());
			mounted = false;
		},
	};
	try { await run({ renderer, timers }); }
	finally {
		renderer.destroy();
		for (const [key, descriptor] of descriptors) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else delete globalThis[key];
		}
		dom.window.close();
	}
}

test('treats raw HTML as paragraph text', () => {
	const [block] = parseMarkdownBlocks('Hello <script>alert(1)</script>');
	assert.equal(block?.type, 'paragraph');
	assert.equal(block?.type === 'paragraph' && block.text, 'Hello <script>alert(1)</script>');
});

test('rejects unsafe hrefs and keeps http(s), mailto, and relative links', () => {
	assert.equal(safeHref('javascript:alert(1)'), undefined);
	assert.equal(safeHref('data:text/html,hi'), undefined);
	assert.equal(safeHref('vbscript:msg'), undefined);
	assert.equal(safeHref('//evil.example'), undefined);
	assert.equal(safeHref('file:///etc/passwd'), undefined);
	assert.equal(safeHref('https://socratink.com/docs'), 'https://socratink.com/docs');
	assert.equal(safeHref('mailto:hello@example.com'), 'mailto:hello@example.com');
	assert.equal(safeHref('#section'), '#section');
	assert.equal(safeHref('/local'), '/local');
});

test('keeps parentheses inside markdown link hrefs', () => {
	assert.deepEqual(parseInline('[Wiki](https://en.wikipedia.org/wiki/Foo_(bar))'), [
		{ type: 'link', href: 'https://en.wikipedia.org/wiki/Foo_(bar)', children: [{ type: 'text', value: 'Wiki' }] },
	]);
});

test('keeps pipes inside inline code and escaped cells', () => {
	const blocks = parseMarkdownBlocks(['| A | B |', '| --- | --- |', '| `x|y` | z \\| w |'].join('\n'));
	assert.deepEqual(blocks, [{ type: 'table', header: ['A', 'B'], rows: [['`x|y`', 'z | w']] }]);
});

describe('parseMarkdownBlocks', () => {
	for (const [name, source, blocks] of [
		['blank input', ' \n\t', []],
		['a paragraph with Windows line breaks', 'one\r\ntwo', [{ type: 'paragraph', text: 'one\ntwo' }]],
		['a first-level heading', '# Topic', [{ type: 'heading', level: 1, text: 'Topic' }]],
		['a sixth-level heading', '###### Topic', [{ type: 'heading', level: 6, text: 'Topic' }]],
		['seven heading markers', '####### Topic', [{ type: 'paragraph', text: '####### Topic' }]],
		['a quote on two lines', '> One\n> Two', [{ type: 'blockquote', text: 'One\nTwo' }]],
		['two hyphens', '--', [{ type: 'paragraph', text: '--' }]],
		['three hyphens', '---', [{ type: 'hr' }]],
		['a code fence with a language', '~~~ts\nlet n = 1;\n~~~', [{ type: 'code', language: 'ts', text: 'let n = 1;' }]],
		['an open code fence', '~~~\nfirst line', [{ type: 'code', language: '', text: 'first line' }]],
		['a continued list item', '- a\n  b\n- c', [{ type: 'list', ordered: false, items: ['a\nb', 'c'] }]],
		// #311: an exercise that goes on after a paragraph keeps its step numbers.
		['an ordered list that starts at 4', '4. four\n5. five', [{ type: 'list', ordered: true, start: 4, items: ['four', 'five'] }]],
		['a change from ordered to unordered items', '1. one\n2. two\n- end', [
			{ type: 'list', ordered: true, items: ['one', 'two'] }, { type: 'list', ordered: false, items: ['end'] },
		]],
		['table rows with missing and extra cells', 'A|B\n---|---\n|one|\ntwo|three|four', [
			{ type: 'table', header: ['A', 'B'], rows: [['one', ''], ['two', 'three']] },
		]],
	]) {
		it(name, () => assert.deepEqual(parseMarkdownBlocks(source), blocks));
	}
});

describe('parseInline', () => {
	const text = (value) => ({ type: 'text', value });
	for (const [name, source, nodes] of [
		['empty text', '', []],
		['plain Unicode', '∑ Δ', [text('∑ Δ')]],
		['an escaped marker', '\\*', [text('*')]],
		['an unfinished code span', '`unfinished', [text('`unfinished')]],
		['literal formatting in a code span', '`*x*`', [{ type: 'code', value: '*x*' }]],
		['strong text', '**yes**', [{ type: 'strong', children: [text('yes')] }]],
		['emphasized text', '_yes_', [{ type: 'em', children: [text('yes')] }]],
		['strong and emphasized text', '***yes***', [{ type: 'strong', children: [{ type: 'em', children: [text('yes')] }] }]],
		['underscores in an identifier', 'item_one_two', [text('item_one_two')]],
		['a link with formatted text', '[**guide**](/docs)', [{ type: 'link', href: '/docs', children: [{ type: 'strong', children: [text('guide')] }] }]],
		['image alt text', '![range diagram](range.png)', [text('range diagram')]],
		['an unfinished link', '[guide](/docs', [text('[guide](/docs')]],
		// #308: a learner reads the calculation the tutor wrote, so maths markers stay text.
		['multiplication with spaces', 'V = 2 * 3 * 4', [text('V = 2 * 3 * 4')]],
		['multiplication between digits', 'The example 2*3*4 is hard to read.', [text('The example 2*3*4 is hard to read.')]],
		['a backslash before a letter (set difference)', 'A\\B', [text('A\\B')]],
		['emphasis with asterisks still works', 'a *real* point', [text('a '), { type: 'em', children: [text('real')] }, text(' point')]],
	]) {
		it(name, () => assert.deepEqual(parseInline(source), nodes));
	}
});

describe('compactMarkdownText', () => {
	for (const [name, source, expected] of [
		['empty text', '', ''],
		['a heading and paragraph', '# Topic\n\nA **strong** claim.', 'Topic A strong claim.'],
		['a quote with inline code', '> Compare `N`', 'Compare N'],
		['a list with emphasis and a link', '- _First_\n- [Next](#second)', 'First Next'],
		['a code block with extra whitespace', '~~~\na  b\n  c\n~~~', 'a b c'],
		['a table with inline formatting', 'A|B\n---|---\n*x*|y', 'A B x y'],
		['a separator between two paragraphs', 'before\n\n---\n\nafter', 'before after'],
		['a feedback report with a calculation (#308)', 'The example 2*3*4 is hard to read.', 'The example 2*3*4 is hard to read.'],
		['spaced multiplication and set difference (#308)', 'V = 2 * 3 * 4 and A\\B', 'V = 2 * 3 * 4 and A\\B'],
	]) {
		it(name, () => assert.equal(compactMarkdownText(source), expected));
	}
});

describe('safeHref', () => {
	for (const [name, raw, expected] of [
		['a blank address', '  ', undefined],
		['a document name containing whitespace', 'two words', undefined],
		['a URL with outer whitespace', '  https://example.com/help  ', 'https://example.com/help'],
		['a plain HTTP address', 'http://example.com/read', 'http://example.com/read'],
		['an uppercase HTTP scheme', 'HTTP://example.com/read', 'HTTP://example.com/read'],
		['a relative document', '../notes/lesson.md', '../notes/lesson.md'],
		['a query on the current page', '?topic=math', '?topic=math'],
	]) {
		it(name, () => assert.equal(safeHref(raw), expected));
	}
});

test('an empty update hides the previous turn and the next update restores it', async () => {
	await withRenderer(async ({ renderer }) => {
		renderer.update('# Previous');
		renderer.update('');
		assert.equal(renderer.element.firstElementChild.hidden, true);
		assert.equal(renderer.element.firstElementChild.childElementCount, 0);
		renderer.update('## Next');
		assert.equal(renderer.element.firstElementChild.hidden, false);
		assert.equal(renderer.element.querySelector('h2').textContent, 'Next');
	});
});

test('copy writes the text of the selected code block', async () => {
	const writes = [];
	await withRenderer(async ({ renderer }) => {
		renderer.update('~~~sh\nprintf "%s" sample\n~~~');
		await act(async () => copyButtons(renderer)[0].click());
		assert.deepEqual(writes, ['printf "%s" sample']);
	}, async (value) => { writes.push(value); });
});

const tutorMap = '```text\nTopic: tides                 overall: ####...... 40%\n'
	+ 'Moon\'s pull        [######....]  3/5  <- current focus\nTwo bulges         [##........]  1/5\n```';

test('Earlier steps names the ideas in the tutor\'s text map, not the levels it guessed', () => {
	assert.equal(compactMarkdownText(`Here is where you stand.\n\n${tutorMap}\n\nReady?`), 'Here is where you stand. Moon\'s pull, Two bulges Ready?');
	assert.equal(compactMarkdownText('```\nx = 3/5\ny = 2/5\n```'), 'x = 3/5 y = 2/5');
});

describe('isTutorSkillMap', () => {
	for (const [name, code, expected] of [
		['the tutor\'s map with ASCII bars', 'a  [####......]  2/5\nb  [##........]  1/5', true],
		['the tutor\'s map with block bars', 'a  ████░░░░  2/5\nb  ██░░░░░░  1/5', true],
		['one bar line is not a map', 'a  [####......]  2/5', false],
		['fractions without bars stay code', 'x = 3/5\ny = 2/5', false],
	]) {
		it(name, () => assert.equal(isTutorSkillMap(code), expected));
	}
});

// Two maps that disagree confuse the learner (UX dogfood, Dec 4): once the app has drawn the map,
// the tutor's text map gives way to a link that opens it. Before that, the text map stays.
test('the tutor\'s text map becomes an Open your map link once the app has a map', async () => {
	await withRenderer(async ({ renderer }) => {
		renderer.update(`Here is where you stand.\n\n${tutorMap}`);
		assert.equal(copyButtons(renderer).length, 1, 'no map yet: the text map shows');
		let opened = 0;
		renderer.update(`Here is where you stand.\n\n${tutorMap}\n\n\`\`\`\nx = 3/5\n\`\`\``, () => { opened += 1; });
		const link = [...renderer.element.querySelectorAll('button')].find((button) => button.textContent === 'Open your map');
		assert.ok(link, 'the map block is replaced by a link');
		assert.doesNotMatch(renderer.element.textContent, /current focus/);
		assert.equal(copyButtons(renderer).length, 1, 'other code blocks stay code');
		await act(async () => link.click());
		assert.equal(opened, 1);
	});
});

// Mastery scope, 2026-12-11 ("Hide it in the app", founder): the app map shows no level, so the tutor's
// "3/5" levels stay out of sight. No map is drawn from a chat (Jon, 2026-12-29), so no line may promise one. With skill maps off the text map stays.
// Astra on PR 752: with the block left out whole, "Here is where you stand." stood over nothing.
test('with no map in the app, the tutor\'s text map shows the ideas it names, without its levels, and nothing says a map is coming', async () => {
	await withRenderer(async ({ renderer }) => {
		renderer.update(`Here is where you stand.\n\n${tutorMap}\n\n\`\`\`\nx = 3/5\n\`\`\``, 'none');
		assert.doesNotMatch(renderer.element.textContent, /map/i);
		assert.doesNotMatch(renderer.element.textContent, /[0-5]\/5 +<- current focus|1\/5/);
		assert.deepEqual([...renderer.element.querySelectorAll('li')].map((item) => item.textContent), ['Moon\'s pull', 'Two bulges']);
		assert.equal(renderer.element.querySelectorAll('button').length, 1, 'no Open your map link before there is a map; the one button is Copy');
		assert.equal(copyButtons(renderer).length, 1, 'other code blocks stay code');
	});
});

// Critique fix 1: the room's opening question stood apart, but each later question was a plain last
// sentence, so the learner had to find what to answer. The closing question now stands on its own.
describe('splitQuestion', () => {
	const cases = [
		['a lead-in in the same paragraph', 'Right, the base case stops it. Now, when `fact(3)` calls `fact(2)`, which call finishes first?',
			{ lead: 'Right, the base case stops it.', question: 'Now, when `fact(3)` calls `fact(2)`, which call finishes first?' }],
		['a question alone', 'Which call returns first?', { lead: '', question: 'Which call returns first?' }],
		['a question bolded whole', 'Close. **Which call returns first?**', { lead: 'Close.', question: 'Which call returns first?' }],
		['an abbreviation and code', 'Use a dict, e.g. `d.get(k)`. What does it return?', { lead: 'Use a dict, e.g. `d.get(k)`.', question: 'What does it return?' }],
		['a full stop inside code', 'Call `obj.m(). Then` again. What happens?', { lead: 'Call `obj.m(). Then` again.', question: 'What happens?' }],
		['an earlier question mark', 'Good! Why? Because x. So what next?', { lead: 'Good! Why? Because x.', question: 'So what next?' }],
		['emphasis across sentences', '**Close. Which call returns first?**', { lead: '', question: 'Close. Which call returns first?' }],
		['italic lead', '*Close.* Which call returns first?', { lead: '*Close.*', question: 'Which call returns first?' }],
		['an ellipsis', 'Hmm... what happens next?', { lead: '', question: 'Hmm... what happens next?' }],
	];
	for (const [name, text, expected] of cases) it(name, () => assert.deepEqual(splitQuestion(text), expected));
	it('a paragraph that asks nothing', () => assert.equal(splitQuestion('Take your time. Think it through.'), undefined));
});

// One-room browser walk, 2026-12-25: a page room's written question ends in a full stop, so the one graded question looked
// like plain chat.
test('a page room\'s written question is set apart as a question', () => {
	const goal = 'Explain why water moves toward the side with more dissolved in it';
	const view = (text, props) => new JSDOM(renderToStaticMarkup(createElement(Markdown, { text, asks: true, ...props }))).window.document;
	const apart = (document) => document.querySelector('.turn-question')?.textContent;
	const written = explainQuestion(goal);
	const asked = view(`Look at the salt again.\n\n${written}`);
	assert.equal(apart(asked), written);
	assert.deepEqual([...asked.querySelectorAll('p:not(.turn-question)')].map((p) => p.textContent), ['Look at the salt again.']);
	const two = explainQuestion('Explain osmosis. Say what moves, and why');
	assert.equal(apart(view(`Yes.\n\n${two}`)), two, 'a goal of two sentences stays whole');
	assert.equal(apart(view(`Think of the salt.\n\n${written}`, { reveal: { kind: 'hint' } })), written, 'under a hint too: code wrote it, it is not the hint');
	const before = `Write it from memory, in your own words: ${goal}.`;
	assert.equal(apart(view(`Yes.\n\n${before}`)), before, 'a map stored before 2026-12-26 holds the older words');
	assert.equal(apart(view(`Yes.\n\n${written}`, { asks: false })), undefined);
});

test('a reply that asks sets its question apart, and other replies stay as written', () => {
	const view = (text, props = {}) => new JSDOM(renderToStaticMarkup(createElement(Markdown, { text, ...props }))).window.document;
	const asked = view('That is the base case.\n\nRight. Now, which call returns first?', { asks: true });
	assert.equal(asked.querySelector('.turn-question').textContent, 'Now, which call returns first?');
	assert.deepEqual([...asked.querySelectorAll('p:not(.turn-question)')].map((p) => p.textContent), ['That is the base case.', 'Right.']);
	assert.equal(view('Which call returns first?').querySelector('.turn-question'), null, 'only a turn that asks');
	assert.equal(view('Steps:\n\n- Which call returns first?', { asks: true }).querySelector('.turn-question'), null, 'a list stays a list');
	assert.equal(view('Count the tiles. Which one?', { asks: true, reveal: { kind: 'hint' } }).querySelector('.turn-question'), null,
		'a reveal keeps its own marking');
});
