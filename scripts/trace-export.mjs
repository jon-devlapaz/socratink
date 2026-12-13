// Exports one study participant's sessions: every conversation they own, each learner turn with the
// tutor's reply, cards, the model that answered, the grades stored for it, and every trace event
// (socratink_events: each model call's request and raw reply, and what judging did). Read-only.
// Prints JSON with the learner's words: keep the output private and delete it with the study notes.
//
//   node scripts/trace-export.mjs <invite code from the participant's link, /?invite=<code>>
//
// A turn with no stored grade is marked unknown unless a judge event says why. A model call with a start
// event and no end event was cut off (listed under unfinished). Reads DATABASE_URL when set, else local SQLite.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import pg from 'pg';
import { resolveDatabaseTarget } from '../src/config/database.ts';
import { readSnapshot } from '../src/server/durable/projection.ts';
import { createDurableStorage } from '../src/server/durable/storage.ts';

const noCheck = 'unknown: no grade stored (not judged, judging skipped or failed, or not an answer)';

/** Pure: one entry per conversation, each learner turn paired with its reply and stored grades. */
export function traceOf(conversations) {
	return conversations.map(({ id, mapHome, snapshot, checks, events = [] }) => {
		const replies = new Map(snapshot.messages.filter((message) => message.role === 'assistant').map((message) => [message.submissionId, message]));
		const turns = snapshot.messages.filter((message) => message.role === 'user').map((message) => {
			const reply = replies.get(message.submissionId);
			const graded = checks.filter((check) => check.submissionId === message.submissionId);
			return {
				submissionId: message.submissionId,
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
		return { id, mapHome, revision: snapshot.revision, turns, events, unfinished };
	});
}

const sql = {
	invites: `SELECT code, user_id FROM socratink_invites`,
	events: `SELECT * FROM socratink_events ORDER BY at, id`,
	aliases: `SELECT guest_user_id, durable_user_id FROM socratink_user_aliases`,
	conversations: `SELECT id, owner_user_id, created_at FROM socratink_conversations ORDER BY created_at`,
	checks: `SELECT conversation_id, check_json FROM socratink_checks ORDER BY seq`,
	links: `SELECT conversation_id, map_conversation_id FROM socratink_map_links`,
};

async function readRows(target) {
	if (target.kind === 'postgres') {
		const client = new pg.Client({ connectionString: target.connectionString });
		await client.connect();
		try {
			await client.query('BEGIN READ ONLY');
			const rows = {};
			for (const [name, text] of Object.entries(sql)) rows[name] = (await client.query(text).catch(() => ({ rows: [] }))).rows;
			return rows;
		} finally {
			await client.end();
		}
	}
	if (!existsSync(target.filename)) throw new Error(`No local database at ${target.filename}.`);
	const database = new DatabaseSync(target.filename, { readOnly: true });
	try {
		const rows = {};
		for (const [name, text] of Object.entries(sql)) {
			try { rows[name] = database.prepare(text).all(); } catch { rows[name] = []; }
		}
		return rows;
	} finally {
		database.close();
	}
}

/** Every learner who opened this invite link, with the guest ids that became them on sign-in. */
export function ownersFor(code, rows) {
	const invited = rows.invites.filter((row) => row.code === code).map((row) => row.user_id);
	if (invited.length === 0) throw new Error(`No learner opened invite ${code}.`);
	const linked = rows.aliases.filter((row) => invited.includes(row.durable_user_id) || invited.includes(row.guest_user_id))
		.flatMap((row) => [row.guest_user_id, row.durable_user_id]);
	return [...new Set([...invited, ...linked])];
}

function eventOf(row) {
	return { at: row.at, name: row.name, traceId: row.trace_id, spanId: row.span_id,
		...(row.submission_id ? { submissionId: row.submission_id } : {}), attributes: JSON.parse(row.attributes) };
}

export async function exportTrace(code, target = resolveDatabaseTarget(process.env)) {
	const rows = await readRows(target);
	const owners = ownersFor(code.trim(), rows);
	const ownedEvents = rows.events.filter((row) => owners.includes(row.owner_user_id));
	const ids = [...new Set([...rows.conversations.filter((row) => owners.includes(row.owner_user_id)).map((row) => row.id),
		...ownedEvents.map((row) => row.conversation_id).filter(Boolean)])];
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
		console.error('Usage: node scripts/trace-export.mjs <invite code>');
		process.exit(2);
	}
	console.log(JSON.stringify(await exportTrace(code), null, 2));
}
