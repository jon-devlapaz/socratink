import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { layoutGraph, lineHitsBox, nameBox, pathOrder } from '../src/ui/skill-graph-layout.ts';
import { ideas } from '../src/ui/skill-graph-sample.ts';
import { startStaticServer } from './static-test-server.mjs';

// The skill graph page (Jon, 2026-12-25). Failure cases: two names overlap, a line runs through a name or a dot covers
// one, an idea sits left of something it leans on, the phone shows a tiny graph instead of a path, opening an
// explanation moves the map or lands off the screen, more than one explanation shows, a link is not drawn or not said to a
// screen reader, or an idea reads as explained with no words of the student's.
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

test('no graph is given where names cannot all be clear', () => {
	assert.equal(layoutGraph(ideas, new Map(ideas.map(({ id }) => [id, { width: 220, height: 42 }])), 700, 400), undefined);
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
const view = (page) => page.locator('#graph').getAttribute('data-view');
const onScreen = (locator) => locator.evaluate((element) => {
	const box = element.getBoundingClientRect();
	return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
});
/** Links whose drawn ends are not beside the two ideas they join. */
const looseLinks = (page) => page.locator('.graph-link').evaluateAll((lines) => {
	const map = document.querySelector('#map').getBoundingClientRect();
	const near = (point, id) => {
		const dot = document.querySelector(`[aria-controls="words-${id}"] .graph-dot`).getBoundingClientRect();
		return Math.hypot(map.left + point.x - dot.left - dot.width / 2, map.top + point.y - dot.top - dot.height / 2) < 18;
	};
	return lines.filter((line) => !near(line.getPointAtLength(0), line.dataset.from) || !near(line.getPointAtLength(line.getTotalLength()), line.dataset.to))
		.map((line) => `${line.dataset.from} to ${line.dataset.to}`);
});
const places = (page) => page.locator('.graph-dot').evaluateAll((dots) => dots.map((dot) => {
	const box = dot.getBoundingClientRect();
	return [Math.round(box.left + scrollX), Math.round(box.top + scrollY)];
}));

const links = ideas.flatMap((idea) => idea.leansOn.map((from) => `${from} to ${idea.id}`)).sort();

for (const [width, height, drawn] of [[320, 568, 'path'], [360, 740, 'path'], [375, 812, 'path'], [390, 844, 'path'], [640, 900, 'path'], [768, 600, 'path'], [844, 390, 'path'],
	[768, 1024, 'graph'], [1024, 768, 'graph'], [1280, 720, 'graph'], [1366, 625, 'graph'], [1440, 900, 'graph'], [1920, 1080, 'graph']]) {
	test(`at ${width} by ${height} the ${drawn} is clear, and an explanation opens on the screen without moving it`, async (t) => {
		const page = await open(t, width, height);
		assert.equal(await view(page), drawn);
		assert.deepEqual(await clashes(page), []);
		assert.deepEqual(await page.locator('.graph-link').evaluateAll((lines) => lines.map((line) => `${line.dataset.from} to ${line.dataset.to}`).sort()), links);
		assert.deepEqual(await looseLinks(page), []);
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
		const before = await places(page);
		if (drawn === 'path') {
			assert.equal(new Set(before.map(([x]) => x)).size, 1, 'the path is one column');
			assert.deepEqual(before.map(([, y]) => y), before.map(([, y]) => y).sort((a, b) => a - b), 'read from the top down');
		}
		for (const idea of ideas) {
			await page.getByRole('button', { name: new RegExp(`^${idea.name},`) }).click();
			const words = page.locator('.graph-words:visible');
			assert.deepEqual(await words.allTextContents(), [idea.words ? `“${idea.words}”` : 'Not explained yet.']);
			assert.ok(await onScreen(words), `${idea.name} is explained on the screen`);
			assert.ok(await words.evaluate((line) => line.clientHeight < 1.9 * parseFloat(getComputedStyle(line).lineHeight)), `${idea.name} fits on one line`);
			assert.deepEqual(await places(page), before);
		}
		await page.keyboard.press('Escape');
		assert.equal(await page.locator('.graph-words:visible').count(), 0);
	});
}

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [844, 390], [960, 1100], [1280, 800], [1920, 1080]]) {
	test(`at double text size, ${width} by ${height} shows whole names clear of each other, with nothing off the side`, async (t) => {
		const page = await open(t, width, height);
		await page.addStyleTag({ content: 'html { font-size: 32px; }' });
		await page.waitForTimeout(400);
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		assert.ok(await page.locator('.graph-name').evaluateAll((names) => names.every((name) => name.getBoundingClientRect().right <= innerWidth)));
		assert.deepEqual(await clashes(page), []);
		for (const idea of ideas) {
			await page.getByRole('button', { name: new RegExp(`^${idea.name},`) }).click();
			assert.ok(await onScreen(page.locator('.graph-words:visible')), `${idea.name} is explained on the screen`);
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${idea.name}'s words stay on the screen`);
		}
	});
}

test('a screen reader hears what each idea leans on', async (t) => {
	const page = await open(t, 1280, 800);
	const said = (name) => page.getByRole('button', { name: new RegExp(`^${name},`) }).evaluate((button) => document.getElementById(button.getAttribute('aria-describedby')).textContent);
	assert.equal(await said('Membranes'), 'Leans on Water and Big molecules.');
	assert.equal(await said('Chemical bonds'), 'Leans on no other idea.');
});

test('a resized window changes between the path and the graph, and leaves no line behind', async (t) => {
	const page = await open(t, 390, 844);
	await page.getByRole('button', { name: /^Natural selection,/ }).click();
	for (const [width, height, drawn] of [[1280, 800, 'graph'], [390, 844, 'path'], [1024, 768, 'graph'], [1024, 500, 'path']]) {
		await page.setViewportSize({ width, height });
		await page.waitForFunction((wanted) => document.querySelector('#graph').dataset.view === wanted, drawn);
		await page.waitForTimeout(200);
		assert.deepEqual(await looseLinks(page), []);
		assert.deepEqual(await clashes(page), []);
		assert.ok(await onScreen(page.locator('.graph-words:visible')), `the open explanation is still on the screen at ${width} by ${height}`);
	}
});
