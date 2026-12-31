import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { journalView } from '../src/learning/journal-view.ts';
import { recordCheck } from '../src/learning/skill-map.ts';
import { evidenceSentence, footLine, mapNews, mapView, markWords } from '../src/learning/skill-map-view.ts';
import { MapRail } from '../src/ui/map-rail.tsx';
import { legendKeys } from '../src/ui/skill-map-layout.ts';
import { RoomDetails, roomLabel } from '../src/ui/skill-map.tsx';
import { pageMap } from './page-room-fixture.mjs';

// Browser walk, 2026-12-26: a learner answered a page room's first question with no hint and no explanation, and every
// screen said "with help". The first answer is stored so that it earns nothing (PEDAGOGY.md rule 5); the words may not
// call that help.
const day = (n) => new Date(2026, 11, n, 15);

/** A page room after these answers, a day apart, as the judge stores them: the first with no `later`, each check after it numbered. */
function roomAfter(...answers) {
	const checks = answers.map((fields, turn) => {
		const made = recordCheck({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
			{ map: pageMap(), checks: [], reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn: turn * 1_000, at: day(1 + turn).toISOString(),
				seenHelp: turn === 0 || fields.aided === true, ...(turn ? { later: turn - 1 } : {}) });
		assert.equal(made.ok, true, JSON.stringify(made.problems));
		return made.value;
	});
	return { checks, view: mapView(pageMap(), checks, 'page-1') };
}
const documentOf = (element) => new JSDOM(`<body>${renderToStaticMarkup(element)}</body>`).window.document;
const details = (view) => documentOf(createElement(RoomDetails, { map: view, room: view.rooms[0] }));
const rail = (view, news) => documentOf(createElement(MapRail, { map: view, news, onOpen() {} }));
const help = /help/iu;
/** The one place "help" may stand: the next check is taken "without help". */
const withoutNextCheck = (text) => text.replaceAll(', without help', '');
const firsts = [{}, { result: 'partial' }, { result: 'wrong' }, { result: 'wrong', dontKnow: true }];

test('on day one no screen says a page room\'s first answer had help', (t) => {
	t.mock.method(Date, 'now', () => day(1).getTime() + 60_000);
	const before = mapView(pageMap(), [], 'page-1');
	for (const answer of firsts) {
		const { checks, view } = roomAfter(answer);
		const why = JSON.stringify(answer);
		const page = details(view);
		assert.equal(page.querySelector('.skill-map-first').textContent, 'First answer saved. Comes back tomorrow.', why);
		assert.equal(page.getElementById('skill-map-answers').textContent, '1 first answer', why);
		assert.equal(page.querySelector('#skill-map-to-clear .skill-map-quiet').textContent, 'Your first answer does not count. Checks from memory do.', why);
		assert.doesNotMatch(withoutNextCheck(page.body.textContent), help, why);
		assert.equal(page.querySelector('.skill-map-help'), null, 'no help dot');
		assert.doesNotMatch(roomLabel(view.rooms[0]), help, why);
		assert.equal(legendKeys(view, new Set()).includes('help'), false, why);
		const news = mapNews(before, view);
		const beside = rail(view, news);
		assert.equal(beside.querySelector('.map-rail-news').textContent, 'First answer saved. Comes back tomorrow.', why);
		assert.equal(beside.querySelector('.skill-map-help'), null, why);
		assert.doesNotMatch(beside.body.innerHTML, /with help/iu, why);
		assert.match(footLine(pageMap(), checks, 's0', Date.now()), /^First answer saved\. Check from memory /u, why);
	}
});

test('once "tomorrow" is not true the rail still says only that the first answer was saved', (t) => {
	const { view } = roomAfter({});
	const news = mapNews(mapView(pageMap(), [], 'page-1'), view);
	t.mock.method(Date, 'now', () => day(2).getTime() - 5 * 3_600_000);
	assert.equal(rail(view, news).querySelector('.map-rail-news').textContent, 'First answer saved');
	assert.equal(details(view).querySelector('.skill-map-first').textContent, 'Your first answer does not count. Checks from memory do.');
});

test('the first answer keeps its label beside later ones, and a later answer with real help keeps "with help"', () => {
	const own = roomAfter({}, {}).view;
	assert.equal(evidenceSentence(own.rooms[0].marks), '2 answers: 1 on your own, 1 first answer.');
	assert.equal(details(own).querySelector('.skill-map-first'), null, 'an answer that counts takes the line away');
	const missed = roomAfter({}, { result: 'wrong' }).view;
	assert.equal(missed.rooms[0].helped, false, 'nobody helped');
	assert.equal(details(missed).querySelector('.skill-map-first').textContent, 'Your first answer does not count. Checks from memory do.');

	const helped = roomAfter({}, { aided: true });
	assert.deepEqual(helped.view.rooms[0].marks, ['first', 'helped']);
	assert.equal(helped.view.rooms[0].helped, true);
	assert.equal(details(helped.view).querySelector('.skill-map-helped').textContent, 'You practiced here with the tutor. Only a later check from memory counts.');
	assert.equal(details(helped.view).querySelector('.skill-map-first'), null, 'one line, not two');
	assert.deepEqual(mapNews(roomAfter({}).view, helped.view), { roomId: 'page-1', text: 'Last answer: practiced' });
});

test('Your words calls it the first answer', () => {
	const { checks, view } = roomAfter({ result: 'partial' }, { aided: true });
	const words = checks.map(({ submissionId }) => ({ submissionId, words: `Words of ${submissionId}.` }));
	const journal = journalView(view, checks, words, day(2).getTime());
	assert.deepEqual(journal.rooms[0].entries.map((entry) => entry.note.mark), ['first', 'helped']);
	assert.equal(markWords.first, 'first answer', 'the page prints the mark\'s words');
});
