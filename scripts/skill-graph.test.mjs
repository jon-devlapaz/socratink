import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { layoutGraph, lineHitsBox, nameBox, pathOrder } from '../src/ui/skill-graph-layout.ts';
import { ideas } from '../src/ui/skill-graph-sample.ts';
import { startStaticServer } from './static-test-server.mjs';

// The skill graph page (Jon, 2026-12-25). Failure cases: two names overlap, a line runs through a name or a dot covers
// one, an idea sits left of something it leans on, the phone shows a tiny graph instead of a path, opening an
// explanation moves the map, more than one explanation shows, or an idea reads as explained with no words of the student's.
const sizes = new Map(ideas.map((idea) => [idea.id, { width: idea.name.length * 7.4, height: 20 }]));

test('an idea comes after everything it leans on, and ideas that lean in a circle are refused', () => {
	const at = new Map(pathOrder(ideas).map((idea, index) => [idea.id, index]));
	assert.equal(at.size, ideas.length);
	for (const idea of ideas) for (const from of idea.leansOn) assert.ok(at.get(from) < at.get(idea.id), `${from} before ${idea.id}`);
	assert.throws(() => pathOrder([{ id: 'a', leansOn: ['b'] }, { id: 'b', leansOn: ['a'] }]), /circle/);
});

test('the graph reads left to right with every name clear, and is the same each time', () => {
	const spots = layoutGraph(ideas, sizes, 1088, 480);
	assert.deepEqual(layoutGraph(ideas, sizes, 1088, 480), spots);
	for (const idea of ideas) for (const from of idea.leansOn) {
		assert.ok(spots.get(from).x < spots.get(idea.id).x, `${from} is left of ${idea.id}`);
		for (const other of ideas) {
			assert.ok(!lineHitsBox(spots.get(from), spots.get(idea.id), nameBox(spots.get(other.id), sizes.get(other.id))), `${from} to ${idea.id} clears ${other.name}`);
		}
	}
});

test('only ideas the student has put into words are explained or in progress', () => {
	for (const idea of ideas) assert.equal(Boolean(idea.words), idea.state !== 'untouched', idea.name);
});

let server;
let browser;
before(async () => {
	server = await startStaticServer();
	browser = await chromium.launch({ headless: true });
});
after(async () => {
	try { await browser?.close(); } finally { await server?.close(); }
});

async function open(t, width, height) {
	const context = await browser.newContext({ viewport: { width, height } });
	t.after(() => context.close());
	const page = await context.newPage();
	page.setDefaultTimeout(5_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(`${server.origin}/skill-graph.html`);
	await page.locator('#map[data-ready]').waitFor();
	return page;
}

/** Names that touch each other, a dot or a line, as drawn. */
const clashes = (page) => page.evaluate(() => {
	const names = [...document.querySelectorAll('.graph-name')].map((name) => ({ text: name.textContent, box: name.getBoundingClientRect() }));
	const meets = (a, b, by) => a.left - by < b.right && a.right + by > b.left && a.top - by < b.bottom && a.bottom + by > b.top;
	const found = [];
	names.forEach((name, at) => {
		for (const other of names.slice(at + 1)) if (meets(name.box, other.box, 4)) found.push(`${name.text} meets ${other.text}`);
		for (const dot of document.querySelectorAll('.graph-dot circle')) if (meets(name.box, dot.getBoundingClientRect(), 0)) found.push(`${name.text} meets a dot`);
	});
	const map = document.querySelector('#map').getBoundingClientRect();
	for (const line of document.querySelectorAll('.graph-link')) {
		const length = line.getTotalLength();
		const under = new Set();
		for (let along = 0; along <= length; along += 2) {
			const point = line.getPointAtLength(along);
			for (const { text, box } of names) {
				if (meets(box, { left: map.left + point.x, right: map.left + point.x, top: map.top + point.y, bottom: map.top + point.y }, 0)) under.add(text);
			}
		}
		for (const text of under) found.push(`a line runs through ${text}`);
	}
	return found;
});
const places = (page) => page.locator('.graph-dot').evaluateAll((dots) => dots.map((dot) => {
	const box = dot.getBoundingClientRect();
	return [Math.round(box.left + scrollX), Math.round(box.top + scrollY)];
}));

for (const [width, height] of [[320, 568], [390, 844], [640, 900], [645, 700], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]]) {
	test(`at ${width}px every name is clear, and an explanation opens without moving the map`, async (t) => {
		const page = await open(t, width, height);
		assert.deepEqual(await clashes(page), []);
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
		const before = await places(page);
		if (width < 768) {
			assert.equal(new Set(before.map(([x]) => x)).size, 1, 'the path is one column');
			assert.deepEqual(before.map(([, y]) => y), before.map(([, y]) => y).sort((a, b) => a - b), 'read from the top down');
		}
		for (const idea of ideas) {
			await page.getByRole('button', { name: new RegExp(`^${idea.name},`) }).click();
			assert.deepEqual(await page.locator('.graph-words:visible').allTextContents(), [idea.words ? `“${idea.words}”` : 'You haven’t explained this yet.']);
			const words = page.locator('.graph-words:visible');
			if (width >= 390) assert.ok(await words.evaluate((line) => line.clientHeight < 1.9 * parseFloat(getComputedStyle(line).lineHeight)), `${idea.name} fits on one line`);
		}
		if (width >= 390) assert.deepEqual(await places(page), before);
		await page.keyboard.press('Escape');
		assert.equal(await page.locator('.graph-words:visible').count(), 0);
	});
}

test('at double text size a phone still shows whole names, with nothing off the side', async (t) => {
	const page = await open(t, 390, 844);
	await page.addStyleTag({ content: 'html { font-size: 32px; }' });
	assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	assert.ok(await page.locator('.graph-name').evaluateAll((names) => names.every((name) => name.getBoundingClientRect().right <= innerWidth)));
});

test('turning a phone sideways and back draws the right one each time', async (t) => {
	const page = await open(t, 390, 844);
	await page.setViewportSize({ width: 844, height: 390 });
	// Two frames on, before a resized window would have rested: the phone's curved lines must already be gone.
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	assert.equal(await page.locator('.graph-link[d*="C"]').count(), 0, 'no curved line is left on the graph');
	assert.deepEqual(await clashes(page), []);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForFunction(() => new Set([...document.querySelectorAll('.graph-dot')].map((dot) => Math.round(dot.getBoundingClientRect().left))).size === 1);
	assert.deepEqual(await clashes(page), []);
});
