import wordmark from './brand-wordmark.png';
import { requireElement } from './dom.ts';
import { graphLine, layoutGraph, pathLine, pathOrder, type Size } from './skill-graph-layout.ts';
import { ideas, subject, type Idea } from './skill-graph-sample.ts';
import { watchSystemAppearance } from './theme.ts';
import './skill-graph.css';

/** The skill graph (Jon, 2026-12-25): ideas as nodes, filled as the student explains them, with their own words a press
 * away. A design on sample data; it reads no learner's record and does not replace the live map. */
const graph = requireElement<HTMLElement>('#graph');
const map = requireElement<HTMLElement>('#map');
const list = requireElement<HTMLOListElement>('#ideas');
const links = requireElement<SVGSVGElement>('#links');
const narrow = window.matchMedia('(max-width: 47.99rem)');
const svgName = 'http://www.w3.org/2000/svg';

const stateWords: Record<Idea['state'], string> = { explained: 'explained', started: 'in progress', untouched: 'not started' };
const path = pathOrder(ideas);
const linkCount = (id: string) => ideas.filter((idea) => idea.leansOn.includes(id)).length + ideas.find((idea) => idea.id === id)!.leansOn.length;
/** An idea with more links is drawn a little larger, as in Obsidian. */
const radiusOf = (id: string) => 5.5 + Math.min(5, linkCount(id)) * 0.8;

type Drawn = { idea: Idea; item: HTMLLIElement; press: HTMLButtonElement; dot: SVGSVGElement; name: HTMLElement; words: HTMLElement };

function drawIdea(idea: Idea): Drawn {
	const item = document.createElement('li');
	item.className = 'graph-idea';
	item.dataset.state = idea.state;

	const press = document.createElement('button');
	press.type = 'button';
	press.className = 'graph-press';
	press.setAttribute('aria-expanded', 'false');
	press.setAttribute('aria-controls', `words-${idea.id}`);
	press.setAttribute('aria-describedby', `leans-${idea.id}`);

	const dot = document.createElementNS(svgName, 'svg');
	dot.setAttribute('class', 'graph-dot');
	dot.setAttribute('viewBox', '-12 -12 24 24');
	dot.setAttribute('aria-hidden', 'true');
	const circle = document.createElementNS(svgName, 'circle');
	circle.setAttribute('r', String(radiusOf(idea.id)));
	dot.append(circle);

	const name = document.createElement('span');
	name.className = 'graph-name';
	name.textContent = idea.name;
	press.setAttribute('aria-label', `${idea.name}, ${stateWords[idea.state]}`);
	press.append(dot, name);

	const words = document.createElement('p');
	words.className = 'graph-words';
	words.id = `words-${idea.id}`;
	words.hidden = true;
	words.textContent = idea.words ? `“${idea.words}”` : 'Not explained yet.';

	// The lines are a picture, so a screen reader is told what each one says.
	const leans = document.createElement('span');
	leans.className = 'sr-only';
	leans.id = `leans-${idea.id}`;
	leans.textContent = idea.leansOn.length ? `Leans on ${idea.leansOn.map((id) => ideas.find((other) => other.id === id)!.name).join(' and ')}.` : 'Leans on no other idea.';

	item.append(press, leans, words);
	return { idea, item, press, dot, name, words };
}

const drawn = path.map(drawIdea);
const byId = new Map(drawn.map((each) => [each.idea.id, each]));
const lines = path.flatMap((idea) => idea.leansOn.map((from) => {
	const line = document.createElementNS(svgName, 'path');
	line.setAttribute('class', 'graph-link');
	line.dataset.from = from;
	line.dataset.to = idea.id;
	line.toggleAttribute('data-held', idea.state === 'explained' && byId.get(from)!.idea.state === 'explained');
	return { from, to: idea.id, line };
}));

let chosen: string | null = null;

const showChosen = () => {
	if (chosen) byId.get(chosen)!.words.scrollIntoView({ block: 'nearest' });
};

function choose(id: string | null) {
	chosen = id;
	for (const { idea, press, words } of drawn) {
		press.setAttribute('aria-expanded', String(idea.id === id));
		words.hidden = idea.id !== id;
	}
	for (const { from, to, line } of lines) line.toggleAttribute('data-near', from === id || to === id);
	showChosen();
}

/** The screen and text size the ideas were last placed for, so opening an explanation never moves them. */
let placedFor = '';
const sizeNow = () => {
	const { clientWidth, clientHeight } = document.documentElement;
	return `${clientWidth}x${clientHeight} at ${getComputedStyle(document.documentElement).fontSize}`;
};

/** The graph is drawn only where it can be read whole: its explanation line is on the screen, and nothing touches a
 * name. A phone, a short window and very large text get the path. */
function graphSpots() {
	if (narrow.matches) return undefined;
	graph.dataset.view = 'graph';
	const foot = map.getBoundingClientRect().bottom + window.scrollY + parseFloat(getComputedStyle(map).marginBottom);
	if (foot > document.documentElement.clientHeight) return undefined;
	const names = new Map(drawn.map(({ idea, name }): [string, Size] => [idea.id, { width: name.offsetWidth, height: name.offsetHeight }]));
	return layoutGraph(ideas, names, map.clientWidth, map.clientHeight);
}

function place() {
	const size = sizeNow();
	if (size === placedFor) return;
	placedFor = size;
	const was = graph.dataset.view;
	const spots = graphSpots();
	graph.dataset.view = spots ? 'graph' : 'path';
	for (const [id, spot] of spots ?? []) {
		const { item } = byId.get(id)!;
		item.style.setProperty('--x', `${spot.x}px`);
		item.style.setProperty('--y', `${spot.y}px`);
		item.dataset.side = spot.side;
	}
	// Only when the drawing itself changes: a phone's address bar resizes the screen in the middle of a scroll.
	if (graph.dataset.view !== was) showChosen();
}

function drawLinks() {
	const frame = map.getBoundingClientRect();
	const centre = (id: string) => {
		const box = byId.get(id)!.dot.getBoundingClientRect();
		return { x: box.left - frame.left + box.width / 2, y: box.top - frame.top + box.height / 2 };
	};
	const step = new Map(path.map((idea, at) => [idea.id, at]));
	for (const { from, to, line } of lines) {
		const a = centre(from);
		const b = centre(to);
		const fromGap = radiusOf(from) + 4;
		const toGap = radiusOf(to) + 4;
		line.setAttribute('d', graph.dataset.view === 'path'
			? pathLine(a, b, step.get(to)! - step.get(from)! - 1, a.x - 4, fromGap, toGap)
			: graphLine(a, b, fromGap, toGap));
	}
}

function draw() {
	place();
	drawLinks();
}

/** Placing takes a moment, so a window being dragged keeps its drawing until it rests. A narrow one is always the path,
 * which follows at once. */
let resting = 0;
function resized() {
	window.clearTimeout(resting);
	if (narrow.matches || sizeNow() === placedFor) draw();
	else {
		drawLinks();
		resting = window.setTimeout(draw, 120);
	}
}

async function start() {
	requireElement<HTMLImageElement>('#wordmark').src = wordmark;
	requireElement('#subject').textContent = subject;
	list.append(...drawn.map(({ item }) => item));
	links.append(...lines.map(({ line }) => line));
	watchSystemAppearance();
	for (const { idea, press } of drawn) press.addEventListener('click', () => choose(chosen === idea.id ? null : idea.id));
	document.addEventListener('click', (event) => {
		if (event.target instanceof Element && !event.target.closest('.graph-idea')) choose(null);
	});
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') choose(null);
	});
	// Names are measured to keep them apart, so the page waits for its own letters before it places anything.
	void map.offsetHeight;
	await document.fonts.ready;
	draw();
	map.dataset.ready = '';
	// A frame later: drawing can resize the map, which an observer must not do while it reports.
	new ResizeObserver(() => requestAnimationFrame(resized)).observe(map);
	window.addEventListener('resize', resized);
}

void start();
