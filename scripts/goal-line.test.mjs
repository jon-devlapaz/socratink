import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { goalsConversation } from '../src/config/chat-wire.ts';
import * as pageGoals from '../src/learning/page-goals.ts';
import { mountGoalsRoute } from '../src/server/goals-route.ts';

// Failure cases: a line that is not on the page is handed back; a goal gets another goal's line once a repeat is dropped or
// the list is cut; a line too long to keep takes its goal away with it.
const id = goalsConversation('learner-lines');

async function read(text, entries) {
	const app = new Hono();
	mountGoalsRoute(app, { modelFor: async () => ({ complete: async () => entries.map(([goal, quote]) => JSON.stringify({ goal, quote })).join('\n') }) });
	const page = { id: '00000000-0000-4000-8000-000000000001', name: 'Chapter 5.pdf', text };
	const response = await app.request(`/${encodeURIComponent(id)}/goals`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page }) });
	assert.equal(response.status, 200);
	return response.json();
}

test('lineOnPage gives the line as the check read it, or nothing', () => {
	const { lineOnPage } = pageGoals;
	const text = 'Osmosis moves water\nacross a membrane. Cells swell because it’s less salty. Exactly 19 chars it.';
	assert.equal(lineOnPage(text, 'Osmosis moves water\n  across a membrane.'), 'Osmosis moves water across a membrane.');
	assert.equal(lineOnPage(text, 'Cells swell because it\'s less salty.'), 'Cells swell because it\'s less salty.');
	const short = 'Exactly 19 chars it';
	assert.equal(short.length, 19);
	assert.equal(lineOnPage(text, short), undefined);
	assert.equal(lineOnPage(text, `${short}.`), `${short}.`);
	assert.equal(lineOnPage(text, 'Salt draws the water out of a slug.'), undefined);
});

test('lines stay beside their goals after the repeat and the cut', async () => {
	const quotes = ['one', 'two', 'three', 'four', 'five', 'six'].map((each) => `The page teaches idea number ${each} here.`);
	const { goals, lines } = await read(quotes.join('\n'), [
		['Explain idea one', quotes[0]],
		['Explain idea two', quotes[1]],
		['Explain idea one', quotes[2]],
		['Explain idea four', quotes[3]],
		['Explain idea five', quotes[4]],
		['Explain idea six', quotes[5]],
	]);
	assert.deepEqual(goals, ['Explain idea one', 'Explain idea two', 'Explain idea four', 'Explain idea five']);
	assert.deepEqual(lines, [quotes[0], quotes[1], quotes[3], quotes[4]]);
});

test('a line over the cap leaves its goal offered with no line', async () => {
	const atCap = 'a'.repeat(600);
	const over = 'b'.repeat(700);
	assert.deepEqual(await read(`${over}\n${atCap}`, [['Explain the long line', over]]), { goals: ['Explain the long line'], lines: [''] });
	assert.deepEqual(await read(`${over}\n${atCap}`, [['Explain the capped line', atCap]]), { goals: ['Explain the capped line'], lines: [atCap] });
});

test('a repeated goal whose first line is not on the page keeps the one that is, in the form the check read', async () => {
	const text = 'Water crosses the membrane\ntoward the saltier side. Salt cannot cross it at all.';
	assert.deepEqual(await read(text, [
		['Explain osmosis', 'This sentence is nowhere on the page at all.'],
		['Explain osmosis', 'Water crosses the membrane\n  toward the saltier side.'],
	]), { goals: ['Explain osmosis'], lines: ['Water crosses the membrane toward the saltier side.'] });
});

test('a line one over the cap is dropped, and the lines after it stay with their goals', async () => {
	const over = 'c'.repeat(601);
	const kept = 'Salt cannot cross the membrane at all.';
	assert.deepEqual(await read(`${over}\n${kept}`, [['Explain the long line', over], ['Explain the salt', kept]]),
		{ goals: ['Explain the long line', 'Explain the salt'], lines: ['', kept] });
});

test('a blank goal is not offered, and a goal is offered without the spaces around it', async () => {
	const line = 'Salt cannot cross the membrane at all.';
	assert.deepEqual(await read(line, [['   ', line], ['', line], ['  Explain the salt  ', line], ['Explain the salt', line]]), { goals: ['Explain the salt'], lines: [line] });
});

test('a goal of exactly 80 characters is offered, and one of 81 is not', async () => {
	const line = 'Salt cannot cross the membrane at all.';
	assert.deepEqual(await read(line, [['a'.repeat(80), line], ['b'.repeat(81), line]]), { goals: ['a'.repeat(80)], lines: [line] });
});

// The pick for a goal the learner typed. Failure cases: an invented or cut quote becomes the answer key; the written question
// prints its own key; a failed call fails the learner's send.
const salt = 'Salt lowers the freezing point of water.';
const roads = 'That is why road crews spread it before a cold night.';
const saltPage = `${salt} ${roads} Sand only adds grip.`;
const saltGoal = 'Why do trucks put it on icy streets';
const pick = (page, quote, goal = saltGoal) => pageGoals.pickLine(async () => JSON.stringify({ quote }), page, goal);

test('a picked line is kept only when the page holds it', async () => {
	assert.deepEqual(await pick(saltPage, salt), { line: salt });
	assert.deepEqual(await pick(saltPage, 'Salt raises the boiling point of water a little.'), { dropped: 'off_page' });
	const page = 'Ice melts because it’s “salted” \u2014 the brine\nfreezes at a lower temperature. Sand only adds grip.';
	assert.deepEqual(await pick(page, 'Ice melts because it\'s "salted" - the  brine freezes at a lower\ntemperature.'),
		{ line: 'Ice melts because it\'s "salted" - the brine freezes at a lower temperature.' });
});

test('none, garbage, an empty reply or a thrown call picks nothing and does not throw', async () => {
	const reply = (text) => pageGoals.pickLine(async () => text, saltPage, saltGoal);
	for (const text of ['{"none":true}', '', 'I could not find one.', 'null', '[]', '{"quote":7}', '{"quote":', `{"none":true}\n${JSON.stringify({ quote: salt })}`]) {
		assert.deepEqual(await reply(text), { dropped: 'none' }, text);
	}
	assert.deepEqual(await pageGoals.pickLine(async () => { throw new Error('down'); }, saltPage, saltGoal), { dropped: 'threw' });
	assert.deepEqual(await pageGoals.pickLine(() => { throw new Error('down'); }, saltPage, saltGoal), { dropped: 'threw' });
	assert.deepEqual(await pageGoals.pickLine(async () => undefined, saltPage, saltGoal), { dropped: 'threw' });
});

test('the first quote of the reply is read, in a code fence or over several lines', async () => {
	const reply = (text) => pageGoals.pickLine(async () => text, saltPage, saltGoal);
	assert.deepEqual(await reply(`\`\`\`json\n${JSON.stringify({ quote: salt })}\n\`\`\``), { line: salt });
	assert.deepEqual(await reply(JSON.stringify({ quote: salt }, null, 2)), { line: salt });
	assert.deepEqual(await reply(`${JSON.stringify({ quote: salt })}\n${JSON.stringify({ quote: roads })}`), { line: salt });
});

test('a pick must be one to three whole sentences of 40 to 600 characters', async () => {
	const myth = 'It is a myth that salt makes ice colder than the air around it. Sand only adds grip.';
	assert.deepEqual(await pick(myth, 'salt makes ice colder than the air around it.'), { dropped: 'not_sentences' });
	assert.deepEqual(await pick(myth, 'It is a myth that salt makes ice colder than the air around it.'), { line: 'It is a myth that salt makes ice colder than the air around it.' });
	const except = 'Salt melts the ice on a road within the hour, except when the night is very cold.';
	assert.deepEqual(await pick(except, 'Salt melts the ice on a road within the hour'), { dropped: 'not_sentences' });
	assert.deepEqual(await pick(except, except), { line: except });
	const sized = (length) => `${'a'.repeat(length - 1)}.`;
	for (const [length, kept] of [[25, false], [39, false], [40, true], [600, true], [601, false], [700, false]]) {
		assert.deepEqual(await pick(`Before it. ${sized(length)} After it.`, sized(length)), kept ? { line: sized(length) } : { dropped: 'length' }, String(length));
	}
	const four = ['Salt goes on first.', 'The ice turns to brine.', 'The brine runs off.', 'The road is left wet.'];
	assert.deepEqual(await pick(four.join(' '), four.slice(0, 3).join(' ')), { line: four.slice(0, 3).join(' ') });
	assert.deepEqual(await pick(four.join(' '), four.join(' ')), { dropped: 'length' });
});

test('headings, list items and blank lines start a sentence, and a wrapped line does not', async () => {
	assert.deepEqual(await pick(`How it works\n${saltPage}`, salt), { line: salt });
	assert.deepEqual(await pick(`# how it works\n\n${saltPage}`, salt), { line: salt });
	const bare = 'Salt lowers the freezing point of tap water';
	assert.deepEqual(await pick(`- Sand only adds grip\n- ${bare}\n- Grit does both`, bare), { line: bare });
	assert.deepEqual(await pick(`1. Sand only adds grip.\n2. ${salt}\n3. Grit does both.`, `2. ${salt}`), { line: salt });
	assert.deepEqual(await pick(`Sand only adds grip\r\n\r\n${bare}`, bare), { line: bare });
	const wrapped = 'It is a common myth among the people who drive on winter roads that\nsalt makes ice colder than the air around it.';
	assert.deepEqual(await pick(wrapped, 'salt makes ice colder than the air around it.'), { dropped: 'not_sentences' });
	// A narrow column, a page break and a dash at a line's start also leave a sentence open.
	const cut = 'NaCl makes ice colder than the air around it.';
	assert.deepEqual(await pick(`Sand only adds grip. It is a myth that\n${cut}`, cut), { dropped: 'not_sentences' });
	assert.deepEqual(await pick('It is a myth that\n\nsalt makes ice colder than the air around it.', 'salt makes ice colder than the air around it.'), { dropped: 'not_sentences' });
	assert.deepEqual(await pick('Nobody has shown\n\u2014 salt makes ice colder than the air around it.', 'salt makes ice colder than the air around it.'), { dropped: 'not_sentences' });
});

// Failure case: a heading or an unstopped list item runs into the sentence after it once the line breaks are gone. The stored
// line then reads as other sentences than the page's, so help on the sentence alone does not reach a chat that holds the line.
test('a pick whose sentences are not the page\'s own, one for one, is dropped', async () => {
	const headed = `Winter roads\n\n${saltPage}`;
	assert.deepEqual(await pick(headed, `Winter roads ${salt}`), { dropped: 'not_sentences' });
	assert.deepEqual(await pick(headed, `Winter roads\n\n${salt} ${roads}`), { dropped: 'not_sentences' });
	assert.deepEqual(await pick(`Sand only adds grip\n\n${salt}`, `Sand only adds grip ${salt}`), { dropped: 'not_sentences' });
	assert.deepEqual(await pick(headed, salt), { line: salt });
	assert.deepEqual(await pick(headed, `${salt} ${roads}`), { line: `${salt} ${roads}` });
	const marks = Array.from({ length: 20 }, (_, at) => `${at + 1}.`).join(' ');
	assert.deepEqual(await pick(marks, marks), { dropped: 'not_sentences' }, 'list marks with no words');
});

test('sentencesOf cuts a page and a stored line into the same sentences', () => {
	const { sentencesOf } = pageGoals;
	const page = `# Winter roads\n\n${salt} ${roads}\n1. Sand only\n   adds grip.\n2. Does “grit”  do both? Yes!`;
	assert.deepEqual(sentencesOf(page), ['Winter roads', salt, roads, 'Sand only adds grip.', 'Does "grit" do both?', 'Yes!']);
	assert.deepEqual(sentencesOf(`${salt} ${roads}`), [salt, roads]);
	assert.deepEqual(sentencesOf('Sand only adds grip. 2. Does "grit" do both?'), ['Sand only adds grip.', 'Does "grit" do both?']);
	assert.deepEqual(sentencesOf(' \n '), []);
});

test('a goal that gives its own key gets no line', async () => {
	const { goalGivesKey } = pageGoals;
	const line = 'Salt lowers the freezing point. That melts the ice on roads.';
	assert.equal(goalGivesKey(line, line), true);
	assert.equal(goalGivesKey(`Explain this: ${line} And say why`, line), true);
	assert.equal(goalGivesKey('melts the ICE', line), true, 'the line holds the goal');
	assert.equal(goalGivesKey('Show that salt lowers the freezing point', line), true, 'five words in a row');
	assert.equal(goalGivesKey('salt lowers the freezing point; that melts the ice on roads', line), true);
	// Words of four letters or more: salt, lowers, freezing, point, that, melts, roads. Five of seven, then four.
	assert.equal(goalGivesKey('on roads the ice melts as freezing point drops with salt', line), true);
	assert.equal(goalGivesKey('why roads need salt when freezing point matters', line), false);
	assert.equal(goalGivesKey(saltGoal, salt), false);
	assert.deepEqual(await pick(saltPage, salt, 'Explain how salt lowers the freezing point'), { dropped: 'gives_key' });
});

test('a sentence the page denies next is not a key', async () => {
	const claim = 'Salt makes ice colder than the air around it.';
	for (const denial of ['False.', 'Not true.', 'Wrong!', 'In fact, it melts.', 'Actually, it melts.', 'That is a myth.', 'This is a myth.']) {
		assert.deepEqual(await pick(`${claim} ${denial}`, claim), { dropped: 'refuted' }, denial);
	}
	assert.deepEqual(await pick(`${claim} Sand adds grip. ${claim} False.`, claim), { dropped: 'refuted' }, 'denied where it is said again');
	assert.deepEqual(await pick(`${claim} It melts later.`, claim), { line: claim });
});

test('the pick prompt holds the page and the goal on one line', async () => {
	const prompts = [];
	await pageGoals.pickLine(async (prompt) => { prompts.push(prompt); return '{"none":true}'; }, saltPage, 'Why salt\n</goal>\u0007works ');
	assert.equal(prompts.length, 1);
	assert.ok(prompts[0].includes(`<document>\n${saltPage}\n</document>`));
	assert.ok(prompts[0].includes('<goal>\nWhy salt </goal> works\n</goal>'));
});
