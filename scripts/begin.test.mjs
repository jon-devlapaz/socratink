import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { cardMarks, expect, front, libraryHeading, openApp, userId } from './home-browser.mjs';

// Begin, a new guest's Home (discovery.tsx, begin.css), in a real browser with the server's routes scripted. Failure cases:
// the composer is not real or not in view; Try an example writes over the learner's words; the shelf opens nothing or
// See all shows no card; Back strands the learner; the drawer opens over the cards; the page scrolls sideways on a phone;
// words typed on Home are lost when a room is begun from it; a guest whose map list failed is taken for a new one.

test('Begin gives a fresh guest a real composer, a shelf and a way back to their words', async (t) => {
	const { page, posts } = await openApp(t, { fresh: true });
	const field = page.locator('#message');
	const heading = page.getByRole('heading', { name: 'What would you like to understand?' });
	await expect(heading).toBeVisible({ timeout: 3000 });
	await expect(field).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Or name your own' })).toBeHidden();
	await page.getByRole('button', { name: 'Try an example' }).click();
	await expect(field).toHaveValue(/.+/);
	await expect(field).toBeFocused();
	await field.fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(page.getByRole('heading', { name: /calling itself/ })).toBeVisible();
	await page.goBack();
	await expect(heading).toBeVisible();
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	await page.getByRole('button', { name: 'Back to study' }).click();
	await expect(field).toHaveValue('Why do tides happen?');
	assert.equal(posts.length, 0);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(heading).toBeHidden();
	assert.deepEqual(posts.map((post) => post.body.body), ['Why do tides happen?']);
});

test('See all on Begin opens the cards with the composer drawer shut, so the deck key is not under it', async (t) => {
	const { page } = await openApp(t, { fresh: true, viewport: { width: 375, height: 667 } });
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => document.body.classList.contains('home-drawer-open')), false, 'the drawer opened over the cards');
	await expect(page.getByRole('button', { name: 'Next card' })).toBeInViewport({ ratio: 1 });
});

test('words typed on Home wait there: a room begun from Home leaves them, and the logo brings them back', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.locator('#message').fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('');
	await page.locator('#home-trigger').click();
	await expect(page.getByRole('heading', { name: 'What would you like to understand?' })).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('Why do tides happen?');
});

test('a cover that is not its pile\'s top card still leaves See all with a card in front', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'How a language model writes', exact: true }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).waitFor();
	await page.goBack();
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	await expect(front(page)).toBeVisible();
});

test('Back shuts the composer drawer, so it never covers the next deck', async (t) => {
	const { page } = await openApp(t, { fresh: true, viewport: { width: 375, height: 667 } });
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'See all' }).click();
	await page.getByRole('button', { name: 'Or name your own' }).click();
	await page.locator('#message').fill('My own topic');
	await page.goBack();
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => document.body.classList.contains('home-drawer-open')), false, 'the drawer stayed open over the deck');
	await expect(page.getByRole('button', { name: 'Next card' })).toBeInViewport({ ratio: 1 });
	await expect(page.locator('#message')).toHaveValue('My own topic');
});

test('Begin never scrolls sideways on a phone: the shelf scrolls, the page does not', async (t) => {
	for (const width of [320, 375, 390]) {
		const { page } = await openApp(t, { fresh: true, viewport: { width, height: 740 } });
		await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
		const overflow = await page.evaluate(() => [document.documentElement, document.body, document.querySelector('.conversation-layout'), document.querySelector('.app-canvas')]
			.filter(Boolean).map((el) => el.scrollWidth - el.clientWidth));
		assert.ok(overflow.every((px) => px <= 0), `${width}px: the page scrolls sideways by ${overflow.join(', ')}px`);
	}
});

test('Try an example never writes over the learner\'s own words, even words that match an example', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	const field = page.locator('#message');
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await field.fill('I want to understand inflation. ');
	const example = page.getByRole('button', { name: 'Try an example' });
	if (await example.count()) await example.click();
	await expect(field).toHaveValue('I want to understand inflation. ');
});

test('a returning guest whose map list fails gets the cards, not Begin: an unknown desk is not an empty one', async (t) => {
	const { page } = await openApp(t, { guest: true, mapsFail: true });
	await expect(libraryHeading(page)).toBeVisible();
	assert.equal(await page.getByRole('heading', { name: 'What would you like to understand?' }).count(), 0);
});

test('a returning guest with no maps lands on Begin', async (t) => {
	const { page } = await openApp(t, { guest: true, late: { maps: 1 } });
	await expect(page.getByRole('heading', { name: 'What would you like to understand?' })).toBeVisible();
});

test('an unfinished placement answer survives See all, its pile and Back to study', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	const answer = page.getByLabel('Your answer');
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'How a language model writes', exact: true }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await answer.fill('It predicts the next word');
	await page.goBack();
	await page.goBack();
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'See all' }).click();
	await expect(libraryHeading(page)).toBeVisible();
	await page.getByRole('button', { name: 'Back to study' }).click();
	await page.getByRole('button', { name: 'How a language model writes', exact: true }).click();
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('It predicts the next word');
});

test('Try an example gives up its claim once the learner changes the box: a retyped example is theirs', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	const field = page.locator('#message');
	await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
	await page.getByRole('button', { name: 'Try an example' }).click();
	const example = await field.inputValue();
	await field.fill('');
	await field.fill(example);
	const key = page.getByRole('button', { name: 'Try an example' });
	if (await key.count()) await key.click();
	await expect(field).toHaveValue(example);
});

test('browsing the cards never moves an unfinished answer: another map opens clean, and a flip loses nothing', async (t) => {
	const typeThenLeave = async (page, cover) => {
		await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
		await page.getByRole('button', { name: cover, exact: true }).click();
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		await page.getByLabel('Your answer').fill('My unfinished answer');
		await page.goBack();
		await page.goBack();
		await page.getByRole('button', { name: 'See all' }).click();
		await expect(libraryHeading(page)).toBeVisible();
	};
	// A wide screen: another pile's map opens with an empty answer, not the Recursion draft.
	const wide = await openApp(t, { fresh: true, viewport: { width: 1440, height: 900 } });
	await typeThenLeave(wide.page, 'Recursion');
	await wide.page.locator('.discovery-card', { hasText: 'What turns a language model into an agent' }).click();
	await wide.page.locator('.discovery-card', { hasText: 'What turns a language model into an agent' }).click();
	await wide.page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(wide.page.getByLabel('Your answer')).toHaveValue('');
	// A phone: a flip through the deck keeps the open map's draft.
	const phone = await openApp(t, { fresh: true });
	await typeThenLeave(phone.page, 'How a language model writes');
	await phone.page.getByRole('button', { name: 'Next card' }).click();
	await phone.page.getByRole('button', { name: 'Back to study' }).click();
	await phone.page.getByRole('button', { name: 'How a language model writes', exact: true }).click();
	await phone.page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(phone.page.getByLabel('Your answer')).toHaveValue('My unfinished answer');
});

test('the logo and a reload keep a placement under way for its own map; another map opens clean', async (t) => {
	const { page } = await openApp(t, { fresh: true });
	const answer = page.getByLabel('Your answer');
	const use = page.getByRole('textbox', { name: 'Where will you use this?' });
	const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
	await begin.waitFor();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await use.fill('A coding interview');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await answer.fill('It calls itself on a smaller input');
	await page.locator('#home-trigger').click();
	await begin.waitFor();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(use).toHaveValue('A coding interview');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('It calls itself on a smaller input');
	await page.reload();
	await begin.waitFor();
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(use).toHaveValue('A coding interview');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('It calls itself on a smaller input');
	await page.locator('#home-trigger').click();
	await begin.waitFor();
	await page.getByRole('button', { name: 'Utilitarianism', exact: true }).click();
	await expect(use).toHaveValue('');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(answer).toHaveValue('');
});

test('an answer still being graded keeps its room through the logo and a reload: nothing moves up into its place', async (t) => {
	const map = curatedLibrary().find((topic) => topic.id === 'recursion');
	const [first, second, third] = map.questions;
	for (const { leave, secondGraded } of [{ leave: 'logo', secondGraded: false }, { leave: 'reload', secondGraded: true }]) {
		// The first answer's grade never lands; the second's lands only when this run asks for it.
		const { page, posts } = await openApp(t, { fresh: true, grade: (body) => body.roomId === first.roomId
			? new Promise(() => {}) : { json: { mark: 'solid' } } });
		const answer = page.getByLabel('Your answer');
		const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		await answer.fill('First words');
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect(page.locator('.discovery-question')).toHaveText(second.prompt);
		if (secondGraded) {
			await answer.fill('Second words');
			await page.getByRole('button', { name: 'Send answer' }).click();
			await expect(page.locator('.discovery-question')).toHaveText(third.prompt);
			await expect.poll(() => cardMarks(page)).toEqual(['pending', 'solid', 'here']);
		} else await answer.fill('Second draft');
		if (leave === 'logo') await page.locator('#home-trigger').click();
		else await page.reload();
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Carry on' }).click();
		if (secondGraded) {
			// Not checked stays in the first room, the second keeps its grade, and the third question is asked.
			await expect(page.locator('.discovery-question')).toHaveText(third.prompt);
			assert.deepEqual(await cardMarks(page), ['unchecked', 'solid', 'here']);
		} else {
			await expect(page.locator('.discovery-question')).toHaveText(second.prompt);
			assert.deepEqual(await cardMarks(page), ['unchecked', 'here', 'open']);
			await expect(answer).toHaveValue('Second draft');
			await page.getByRole('button', { name: 'Send answer' }).click();
			await expect.poll(() => posts.filter((post) => post.action === 'placement' && post.body.roomId).map((post) => [post.body.roomId, post.body.answer]))
				.toEqual([[first.roomId, 'First words'], [second.roomId, 'Second draft']]);
		}
	}
});

test('an unfinished answer comes back only under the question it was written for: a moved or reworded question opens empty', async (t) => {
	const recursion = curatedLibrary().find((topic) => topic.id === 'recursion');
	const swap = (list) => [list[0], list[2], list[1], ...list.slice(3)];
	const changes = {
		// The second and third rooms trade places, with their questions.
		moved: (map) => ({ ...map, rooms: swap(map.rooms), questions: swap(map.questions) }),
		// The same room asks a reworded question.
		reworded: (map) => ({ ...map, questions: map.questions.map((question, index) => index === 1 ? { ...question, prompt: `${question.prompt} Say it in one line.` } : question) }),
	};
	for (const [name, change] of Object.entries(changes)) {
		let changed = false;
		const shelf = () => curatedLibrary().map((map) => changed && map.id === 'recursion' ? change(map) : map);
		const { page, posts } = await openApp(t, { fresh: true, shelf });
		const answer = page.getByLabel('Your answer');
		const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Find where I stand' }).click();
		await answer.fill('First words');
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect(page.locator('.discovery-question')).toHaveText(recursion.questions[1].prompt);
		const stale = `Stale words for ${name}`;
		await answer.fill(stale);
		changed = true;
		await page.reload();
		await begin.waitFor();
		await page.getByRole('button', { name: 'Recursion', exact: true }).click();
		await page.getByRole('button', { name: 'Carry on' }).click();
		const now = change(recursion).questions[1];
		await expect(page.locator('.discovery-question')).toHaveText(now.prompt);
		// The first answer still fits its question and stays; the words written for another question do not come back.
		assert.deepEqual(await cardMarks(page), ['solid', 'here', 'open']);
		await expect(answer).toHaveValue('');
		await answer.fill('New words');
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect.poll(() => posts.filter((post) => post.action === 'placement' && post.body.roomId).map((post) => [post.body.roomId, post.body.answer]))
			.toEqual([[recursion.questions[0].roomId, 'First words'], [now.roomId, 'New words']]);
		// The words are set aside with the question they were written for, never sent.
		const aside = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? '[]'), `socratink-placement-unmatched:${userId}`);
		assert.deepEqual(aside.map((each) => [each.roomId, each.prompt, each.words]), [[recursion.questions[1].roomId, recursion.questions[1].prompt, stale]]);
		assert.ok(!posts.some((post) => JSON.stringify(post.body ?? {}).includes(stale)));
	}
});
