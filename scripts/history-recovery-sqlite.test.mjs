import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { appConfig } from '../src/config/app.config.ts';
import { localAuthFilename } from '../src/config/auth.ts';
import { namespacedConversationId } from '../src/config/session.ts';
import { appFactory, clientFor, oauth, startFixture, until, userMessages } from './durable-smoke-support.mjs';
import { mintSessionFixture } from './session-fixture.mjs';

const first = { nonce: 'history-sqlite-first', marker: 'DURABLE_SQLITE_HISTORY_FIRST',
	question: 'DURABLE_SQLITE_HISTORY_FIRST: Why is the sky blue?', reply: 'Sunlight scatters in the air.' };
const later = { nonce: 'history-sqlite-later', marker: 'DURABLE_SQLITE_HISTORY_LATER',
	question: 'DURABLE_SQLITE_HISTORY_LATER: How do clouds form?', reply: 'Water vapour condenses.' };

async function list(app, session) {
	const response = await fetch(`${app.origin}${appConfig.conversationsPath}`, { headers: { cookie: session.cookie } });
	assert.equal(response.status, 200);
	return (await response.json()).conversations;
}

function onlyEntry(rows, lesson) {
	const matches = rows.filter(({ id }) => id === lesson.id);
	assert.equal(matches.length, 1, 'History must restore exactly one row for the accepted lesson');
	assert.equal(matches[0].title, lesson.question);
	return matches[0];
}

test('SQLite History restores accepted lessons after a failed index write', { timeout: 120_000 }, async () => {
	let fixture, apps, index;
	try {
		fixture = await startFixture();
		apps = appFactory(fixture);
		let app = await apps.start();
		index = new DatabaseSync(join(app.directory, localAuthFilename));
		index.exec('PRAGMA busy_timeout=5000');
		const indexed = (id) => index.prepare('SELECT title FROM socratink_conversations WHERE id=?').all(id).map(({ title }) => title);
		const guest = await mintSessionFixture(app.origin);
		const other = await mintSessionFixture(app.origin);

		async function admitWithFault(session, sample) {
			const id = namespacedConversationId(session.userId, sample.nonce);
			index.exec(`CREATE TRIGGER fixture_history_write BEFORE INSERT ON socratink_conversations
				WHEN NEW.id = '${id}' BEGIN SELECT RAISE(ABORT, 'fixture'); END`);
			const failures = apps.logs.join('').split('conversation_index_failed').length;
			fixture.plan(sample.marker, { text: sample.reply });
			const client = clientFor(app, session, id);
			const response = await fetch(client.url, { method: 'POST', headers: { cookie: session.cookie, 'content-type': 'application/json' },
				body: JSON.stringify({ kind: 'user', body: sample.question }) });
			assert.equal(response.status, 202);
			const { submissionId } = await response.json();
			assert.equal((await client.read(submissionId, { signal: AbortSignal.timeout(20_000) })).text, sample.reply);
			const transcript = await client.history();
			assert.equal(userMessages(transcript).length, 1);
			await until(() => apps.logs.join('').split('conversation_index_failed').length === failures + 1, 'index write failure was reported');
			assert.deepEqual(indexed(id), [], 'the fault must stop the first History write');
			index.exec('DROP TRIGGER fixture_history_write');
			return { ...sample, id, transcript };
		}

		const lesson = await admitWithFault(guest, first);
		assert.deepEqual(await list(app, other), [], 'another learner must not see the lesson');
		const restored = onlyEntry(await list(app, guest), lesson);
		assert.deepEqual(indexed(lesson.id), [first.question]);
		assert.equal(fixture.count(first.marker), 1, 'recovery must not resend the lesson');

		await app.stop('SIGKILL');
		app = await apps.start({ directory: app.directory });
		assert.deepEqual(onlyEntry(await list(app, guest), lesson), restored);
		assert.equal((await fetch(clientFor(app, other, lesson.id).url, { headers: { cookie: other.cookie } })).status, 403);
		const account = await oauth(app, await mintSessionFixture(app.origin), 'synthetic-historysqlite');
		const owner = await oauth(app, guest, 'synthetic-historysqlite');
		assert.equal(owner.userId, account.userId);
		assert.notEqual(owner.userId, guest.userId);
		assert.ok(owner.aliases.includes(guest.userId));
		assert.deepEqual(onlyEntry(await list(app, owner), lesson), restored);
		assert.deepEqual(await clientFor(app, owner, lesson.id).history(), lesson.transcript);

		const laterLesson = await admitWithFault(owner, later);
		fixture.plan(later.marker, { text: 'Drops get heavy.' });
		const client = clientFor(app, owner, laterLesson.id);
		await client.read(await client.send({ message: { kind: 'user', body: 'DURABLE_SQLITE_HISTORY_LATER: What makes rain fall?' } }),
			{ signal: AbortSignal.timeout(20_000) });
		assert.deepEqual(indexed(laterLesson.id), [later.question], 'a later send must not take the first message title');

		const emptyId = namespacedConversationId(owner.userId, 'history-sqlite-empty');
		const rejected = await fetch(clientFor(app, owner, emptyId).url, {
			method: 'POST', headers: { cookie: owner.cookie, 'content-type': 'application/json' },
			body: JSON.stringify({ kind: 'user', body: 'Hint', cardHelp: { kind: 'hint', sourceId: 'missing' } }),
		});
		assert.equal(rejected.status, 409);
		assert.ok(!(await list(app, owner)).some(({ id }) => id === emptyId), 'a conversation without an admission must not appear');
		assert.deepEqual(fixture.errors, []);
	} finally {
		index?.close();
		await Promise.all([apps?.stop(), fixture?.stop()]);
	}
});
