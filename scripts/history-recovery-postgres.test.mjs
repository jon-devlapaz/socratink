import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { namespacedConversationId } from '../src/config/session.ts';
import { startDisposablePostgres } from './durable-postgres-fixture.mjs';
import { appFactory, clientFor, oauth, startFixture, until, userMessages } from './durable-smoke-support.mjs';
import { mintSessionFixture } from './session-fixture.mjs';

const skip = process.env.DURABLE_TEST_POSTGRES !== '1' && 'set DURABLE_TEST_POSTGRES=1';
const repair = {
	nonce: 'history-repair', marker: 'DURABLE_HISTORY_REPAIR',
	question: 'DURABLE_HISTORY_REPAIR: Why is the sky blue?', reply: 'Sunlight scatters in the air.',
};
const restart = {
	nonce: 'history-restart', marker: 'DURABLE_HISTORY_RESTART',
	question: 'DURABLE_HISTORY_RESTART: How do tides work?', reply: 'The Moon pulls on the ocean.',
};

const laterSend = {
	nonce: 'history-later', marker: 'DURABLE_HISTORY_LATER',
	question: 'DURABLE_HISTORY_LATER: How do clouds form?', reply: 'Water vapour condenses.',
};

async function list(app, session) {
	const response = await fetch(`${app.origin}${appConfig.conversationsPath}`, { headers: { cookie: session.cookie } });
	assert.equal(response.status, 200);
	return (await response.json()).conversations;
}

function recoveredEntry(rows, lesson) {
	const matches = rows.filter(({ id }) => id === lesson.id);
	assert.equal(matches.length, 1, 'History must recover exactly one row for the accepted lesson');
	assert.equal(matches[0].title, lesson.question);
	assert.ok(Number.isFinite(Date.parse(matches[0].updatedAt)));
	return matches[0];
}

async function reopen(browser, app, session, lesson, chatPosts) {
	const context = await browser.newContext({ reducedMotion: 'reduce' });
	try {
		await context.addCookies(session.cookie.split(';').map((pair) => {
			const equals = pair.indexOf('=');
			return { name: pair.slice(0, equals).trim(), value: pair.slice(equals + 1), url: app.origin };
		}));
		await context.route('**/*', (route) => {
			const request = route.request();
			const url = new URL(request.url());
			if (url.origin !== app.origin) return route.abort();
			if (request.method() === 'POST' && url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) chatPosts.push(url.pathname);
			return route.continue();
		});
		const page = await context.newPage();
		await page.goto(app.origin);
		const storedId = () => page.evaluate((key) => localStorage.getItem(key), appConfig.chatConversationStorageKey);
		assert.notEqual(await storedId(), lesson.id);
		await page.locator('#menu-trigger').click();
		const response = page.waitForResponse((value) => value.url() === `${app.origin}${appConfig.conversationsPath}`);
		await page.getByRole('button', { name: 'History', exact: true }).click();
		const history = await response;
		assert.equal(history.status(), 200);
		const entry = recoveredEntry((await history.json()).conversations, lesson);
		const row = page.locator('#history-list button').filter({ has: page.getByText(lesson.question, { exact: true }) });
		await expect(row).toHaveCount(1);
		await row.click();
		await expect(page.locator('#active-turn .you')).toContainText(lesson.question);
		await expect(page.locator('#active-turn .assistant')).toContainText(lesson.reply);
		assert.equal(await storedId(), lesson.id);
		return entry;
	} finally {
		await context.close();
	}
}

async function startApp(apps) {
	for (let attempt = 1; ; attempt++) {
		try { return await apps.start(); }
		catch (error) {
			if (attempt === 3 || !error.message.includes('listen EADDRINUSE:')) throw error;
		}
	}
}

test('PostgreSQL History restores accepted lessons after a failed index write', { skip, timeout: 120_000 }, async () => {
	const database = await startDisposablePostgres();
	const pool = new pg.Pool({ connectionString: database.connectionString });
	let fixture, apps, browser;
	const chatPosts = [];
	try {
		assert.match(database.version, /^17\./);
		fixture = await startFixture();
		apps = appFactory(fixture, { databaseUrl: database.connectionString });
		browser = await chromium.launch();
		let app = await startApp(apps);
		const account = await oauth(app, await mintSessionFixture(app.origin), 'synthetic-history');
		const guest = await mintSessionFixture(app.origin);
		const other = await mintSessionFixture(app.origin);
		assert.equal(new Set([account.userId, guest.userId, other.userId]).size, 3);
		assert.deepEqual(await list(app, guest), []);

		async function admitWithFault(session, sample) {
			const id = namespacedConversationId(session.userId, sample.nonce);
			assert.ok([repair, restart, laterSend].includes(sample));
			await pool.query(`ALTER TABLE socratink_conversations ADD CONSTRAINT fixture_history_write
				CHECK (split_part(id, ':', 2) <> '${sample.nonce}') NOT VALID`);
			const failures = apps.logs.join('').split('conversation_index_failed').length;
			fixture.plan(sample.marker, { text: sample.reply });
			const client = clientFor(app, session, id);
			chatPosts.push(id);
			const response = await fetch(client.url, { method: 'POST', headers: { cookie: session.cookie, 'content-type': 'application/json' },
				body: JSON.stringify({ kind: 'user', body: sample.question }) });
			assert.equal(response.status, 202);
			const { submissionId } = await response.json();
			assert.equal((await client.read(submissionId, { signal: AbortSignal.timeout(20_000) })).text, sample.reply);
			const transcript = await client.history();
			assert.equal(userMessages(transcript).length, 1);
			assert.equal((await pool.query('SELECT id FROM socratink_conversations WHERE id=$1', [id])).rowCount, 0);
			await until(() => apps.logs.join('').split('conversation_index_failed').length === failures + 1, 'index write failure was reported');
			assert.ok((await pool.query('SELECT 1 FROM socratink_pi.commits WHERE namespace=$1 LIMIT 1', [id])).rowCount);
			return { ...sample, id, transcript };
		}
		const clearFault = () => pool.query('ALTER TABLE socratink_conversations DROP CONSTRAINT fixture_history_write');
		const guestLesson = await admitWithFault(guest, repair);
		await clearFault();
		assert.deepEqual(await list(app, other), []);
		assert.equal((await pool.query('SELECT id FROM socratink_conversations WHERE id=$1', [guestLesson.id])).rowCount, 0);
		const recovered = await reopen(browser, app, guest, guestLesson, chatPosts);
		assert.equal((await pool.query('SELECT id FROM socratink_conversations WHERE id=$1', [guestLesson.id])).rowCount, 1);
		await app.stop('SIGKILL');
		app = await startApp(apps);
		assert.deepEqual(recoveredEntry(await list(app, guest), guestLesson), recovered);
		assert.deepEqual(await list(app, other), []);
		const foreign = await fetch(clientFor(app, other, guestLesson.id).url, { headers: { cookie: other.cookie } });
		assert.equal(foreign.status, 403);
		const owner = await oauth(app, guest, 'synthetic-history');
		assert.equal(owner.userId, account.userId);
		assert.ok(owner.aliases.includes(guest.userId));
		assert.deepEqual(await reopen(browser, app, owner, guestLesson, chatPosts), recovered);
		assert.deepEqual(await clientFor(app, owner, guestLesson.id).history(), guestLesson.transcript);

		const accountLesson = await admitWithFault(owner, restart);
		await app.stop('SIGKILL');
		await clearFault();
		app = await startApp(apps);
		const restored = await reopen(browser, app, owner, accountLesson, chatPosts);
		assert.deepEqual(await list(app, owner), [restored, recovered]);
		assert.deepEqual(await clientFor(app, owner, accountLesson.id).history(), accountLesson.transcript);
		assert.deepEqual(chatPosts, [guestLesson.id, accountLesson.id]);
		assert.equal(fixture.count(repair.marker), 1);
		assert.equal(fixture.count(restart.marker), 1);

		const laterLesson = await admitWithFault(owner, laterSend);
		await clearFault();
		const next = 'DURABLE_HISTORY_LATER: What makes rain fall?';
		fixture.plan(laterSend.marker, { text: 'Drops get heavy.' });
		const client = clientFor(app, owner, laterLesson.id);
		await client.read(await client.send({ message: { kind: 'user', body: next } }), { signal: AbortSignal.timeout(20_000) });
		const indexed = (await pool.query('SELECT title FROM socratink_conversations WHERE id=$1', [laterLesson.id])).rows;
		assert.deepEqual(indexed, [{ title: laterLesson.question }], 'a later send must not take the first message title');

		const emptyId = namespacedConversationId(owner.userId, 'history-empty');
		const rejected = await fetch(clientFor(app, owner, emptyId).url, {
			method: 'POST', headers: { cookie: owner.cookie, 'content-type': 'application/json' },
			body: JSON.stringify({ kind: 'user', body: 'Hint', cardHelp: { kind: 'hint', sourceId: 'missing' } }),
		});
		assert.equal(rejected.status, 409);
		assert.equal((await pool.query('SELECT 1 FROM socratink_pi.namespaces WHERE namespace=$1', [emptyId])).rowCount, 1);
		assert.ok(!(await list(app, owner)).some(({ id }) => id === emptyId), 'a namespace without admission must not appear');
		assert.deepEqual(fixture.errors, []);
	} finally {
		try {
			await Promise.all([browser?.close(), apps?.stop(), fixture?.stop(), pool.end()]);
		} finally {
			await database.stop();
		}
	}
});
