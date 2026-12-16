// Exports one study participant's sessions: every conversation they own, each learner turn with the
// tutor's reply, cards, the model that answered, the grades stored for it, and every trace event
// (socratink_events: each model call's request and raw reply, and what judging did). Read-only.
// Prints JSON with the learner's words: keep the output private and delete it with the study notes.
//
//   node scripts/trace-export.mjs <the learner's sign-in email>
//   node scripts/trace-export.mjs <invite code from a study link, /?invite=<code>>
//
// A turn with no stored grade is marked unknown unless a judge event says why. A model call with a start
// event and no end event was cut off (listed under unfinished). Each turn keeps its step: what Socratink showed
// or decided before it, such as a due check's question or a room's lesson. Grades that belong to no chat turn,
// such as placement answers, are listed under otherChecks. Reads DATABASE_URL when set, else local SQLite.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import pg from 'pg';
import { resolveAuthStoreTarget } from '../src/config/auth.ts';
import { resolveDatabaseTarget } from '../src/config/database.ts';
import { readSnapshot } from '../src/server/durable/projection.ts';
import { createDurableStorage } from '../src/server/durable/storage.ts';

const noCheck = 'unknown: no grade stored (not judged, judging skipped or failed, or not an answer)';

/** Pure: one entry per conversation, each learner turn paired with its reply and stored grades. */
export function traceOf(conversations) {
	return conversations.map(({ id, mapHome, snapshot, checks, events = [] }) => {
		const replies = new Map(snapshot.messages.filter((message) => message.role === 'assistant').map((message) => [message.submissionId, message]));
		const sent = new Map(snapshot.submissions.map((submission) => [submission.id, submission]));
		const asked = snapshot.messages.filter((message) => message.role === 'user');
		const turns = asked.map((message) => {
			const reply = replies.get(message.submissionId);
			const graded = checks.filter((check) => check.submissionId === message.submissionId);
			const submission = sent.get(message.submissionId);
			return {
				submissionId: message.submissionId,
				...(submission?.outcome ? { outcome: submission.outcome } : {}),
				...(submission?.step ? { step: submission.step } : {}),
				learner: message.text,
				...(message.metadata?.cardAnswer ? { cardAnswer: message.metadata.cardAnswer } : {}),
				...(message.metadata?.cardHelp ? { cardHelp: message.metadata.cardHelp } : {}),
				reply: reply?.text ?? null,
				...(reply?.data?.card ? { cards: reply.data.card } : {}),
				...(reply?.tools?.length ? { tools: reply.tools.map((tool) => ({ name: tool.name, input: tool.input })) } : {}),
				model: reply?.metadata?.socratink?.routedModel ?? null,
				checks: graded,
				...(graded.length ? {} : { noCheck }),
			};
		});
		const ended = new Set(events.filter((event) => event.name === 'gen_ai.end').map((event) => event.spanId));
		const unfinished = events.filter((event) => event.name === 'gen_ai.start' && !ended.has(event.spanId)).map((event) => event.spanId);
		const turnIds = new Set(asked.map((message) => message.submissionId));
		const otherChecks = checks.filter((check) => !turnIds.has(check.submissionId));
		return { id, mapHome, revision: snapshot.revision, turns, otherChecks, events, unfinished };
	});
}

/** One read-only reader over the app database and, for local SQLite, the separate auth file. Every query
 * failure stops the export: a missing table or a lost connection must never read as "no data". */
async function openReader(target, authTarget) {
	const list = (mark) => (count) => `(${Array.from({ length: count }, (_, index) => mark(index + 1)).join(', ') || 'NULL'})`;
	if (target.kind === 'postgres') {
		const client = new pg.Client({ connectionString: target.connectionString });
		await client.connect();
		await client.query('BEGIN READ ONLY');
		return {
			query: async (_store, text, values = []) => (await client.query(text, values)).rows,
			list: list((n) => `$${n}`),
			close: () => client.end(),
		};
	}
	const open = (filename) => {
		if (!existsSync(filename)) throw new Error(`No local database at ${filename}.`);
		return new DatabaseSync(filename, { readOnly: true });
	};
	const databases = { app: open(target.filename), auth: open(authTarget.filename) };
	return {
		query: async (store, text, values = []) => databases[store].prepare(text).all(...values),
		list: list((n) => `?${n}`),
		close: async () => { databases.app.close(); databases.auth.close(); },
	};
}

/** A key with an @ is a sign-in email; any other key is a study invite code. */
const isEmail = (key) => key.includes('@');

/** Reads only this learner's rows: the account (by email) or the invite, the aliases, then what those learners own. */
export async function readRows(reader, key) {
	const code = isEmail(key) ? key.trim().toLowerCase() : key.trim();
	const one = reader.list(1);
	const accounts = isEmail(code) ? await reader.query('auth', `SELECT id, email FROM socratink_users WHERE LOWER(email) IN ${one}`, [code]) : [];
	const invites = isEmail(code) ? [] : await reader.query('app', `SELECT code, user_id FROM socratink_invites WHERE code IN ${one}`, [code]);
	const invited = [...accounts.map((row) => row.id), ...invites.map((row) => row.user_id)];
	const invitedList = reader.list(invited.length);
	const aliases = invited.length ? await reader.query('auth', `SELECT guest_user_id, durable_user_id FROM socratink_user_aliases
		WHERE guest_user_id IN ${invitedList} OR durable_user_id IN ${invitedList}`, invited) : [];
	const rows = { accounts, invites, aliases };
	const owners = ownersFor(code, rows);
	const ownerList = reader.list(owners.length);
	rows.events = await reader.query('app', `SELECT * FROM socratink_events WHERE owner_user_id IN ${ownerList} ORDER BY at, id`, owners);
	rows.conversations = await reader.query('auth', `SELECT id, owner_user_id, created_at FROM socratink_conversations
		WHERE owner_user_id IN ${ownerList} ORDER BY created_at`, owners);
	// A map's own conversation can hold placement answers and no chat: find it by its stored map and checks too.
	rows.mapped = [...await reader.query('app', `SELECT DISTINCT conversation_id FROM socratink_maps WHERE owner_user_id IN ${ownerList}`, owners),
		...await reader.query('app', `SELECT DISTINCT conversation_id FROM socratink_checks WHERE owner_user_id IN ${ownerList}`, owners)];
	const ids = [...new Set([...rows.conversations.map((row) => row.id), ...rows.events.map((row) => row.conversation_id).filter(Boolean),
		...rows.mapped.map((row) => row.conversation_id)])];
	const idList = reader.list(ids.length);
	rows.checks = ids.length ? await reader.query('app', `SELECT conversation_id, check_json FROM socratink_checks WHERE conversation_id IN ${idList} ORDER BY seq`, ids) : [];
	rows.links = ids.length ? await reader.query('app', `SELECT conversation_id, map_conversation_id FROM socratink_map_links WHERE conversation_id IN ${idList}`, ids) : [];
	return { rows, ids };
}

/** The learner with this sign-in email, or every learner who opened this invite link, with the guest ids that became them on sign-in. */
export function ownersFor(key, rows) {
	const invited = isEmail(key)
		? (rows.accounts ?? []).filter((row) => row.email?.toLowerCase() === key.trim().toLowerCase()).map((row) => row.id)
		: rows.invites.filter((row) => row.code === key).map((row) => row.user_id);
	if (invited.length === 0) throw new Error(isEmail(key) ? `No account has the email ${key}.` : `No learner opened invite ${key}.`);
	const linked = rows.aliases.filter((row) => invited.includes(row.durable_user_id) || invited.includes(row.guest_user_id))
		.flatMap((row) => [row.guest_user_id, row.durable_user_id]);
	return [...new Set([...invited, ...linked])];
}

function eventOf(row) {
	return { at: row.at, name: row.name, traceId: row.trace_id, spanId: row.span_id,
		...(row.submission_id ? { submissionId: row.submission_id } : {}), attributes: JSON.parse(row.attributes) };
}

export async function exportTrace(code, target = resolveDatabaseTarget(process.env), authTarget = resolveAuthStoreTarget(process.env)) {
	const reader = await openReader(target, authTarget);
	let read;
	try { read = await readRows(reader, code.trim()); } finally { await reader.close(); }
	const { rows, ids } = read;
	const ownedEvents = rows.events;
	const home = new Map(rows.links.map((link) => [link.conversation_id, link.map_conversation_id]));
	const storage = createDurableStorage(target);
	try {
		const conversations = [];
		for (const id of ids) {
			const reader = await storage.read(id);
			try {
				const snapshot = await readSnapshot(reader, { showEmptyHintNotice: false });
				const checks = rows.checks.filter((row) => row.conversation_id === id).map((row) => JSON.parse(row.check_json));
				const events = ownedEvents.filter((row) => row.conversation_id === id).map(eventOf);
				conversations.push({ id, mapHome: home.get(id) ?? id, snapshot, checks, events });
			} finally {
				await reader.close(BACKGROUND_CONTEXT);
			}
		}
		return { code, exportedAt: new Date().toISOString(), conversations: traceOf(conversations) };
	} finally {
		await storage.close?.();
	}
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const code = process.argv[2];
	if (!code) {
		console.error('Usage: node scripts/trace-export.mjs <sign-in email | invite code>');
		process.exit(2);
	}
	console.log(JSON.stringify(await exportTrace(code), null, 2));
}
