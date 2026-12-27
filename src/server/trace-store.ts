import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { resolveDatabaseTarget, type DatabaseTarget } from '../config/database.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { sharedPostgresPool } from './postgres-pool.ts';
import type { AuthPgClient } from './auth-db.ts';
import { setupOnce } from './setup-once.ts';

/** One append-only row per event: each model call writes a start row and an end row with the same span,
 * so a call cut off when a serverless function stopped shows as a start with no end. Attribute names
 * follow the OpenTelemetry GenAI conventions (gen_ai.*) where one exists; ours are socratink.*.
 * Transcripts stay in the durable store; this keeps what it lacks: every model request and reply,
 * failures and skips included. Never a credential. */
export type TraceEvent = {
	name: 'gen_ai.start' | 'gen_ai.end' | 'socratink.judge';
	traceId: string; spanId: string; parentSpanId?: string;
	conversationId?: string; submissionId?: string;
	attributes: Record<string, unknown>;
	at?: Date;
};
export type TraceRow = Omit<TraceEvent, 'at' | 'attributes'> & { id: string; at: string; ownerUserId?: string; attributes: Record<string, unknown> };

export interface TraceStore {
	record(event: TraceEvent): Promise<void>;
	/** Links a study invite code to the learner who opened the link. Opening it again changes nothing. */
	recordInvite(code: string, userId: string, at?: Date): Promise<void>;
	close(): Promise<void>;
}

/** Codes are opaque: the facilitator keeps which code is which participant, outside the app. */
export const inviteCodePattern = /^[A-Za-z0-9_-]{6,64}$/u;

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS socratink_events (
	id TEXT PRIMARY KEY,
	at TEXT NOT NULL,
	name TEXT NOT NULL,
	trace_id TEXT NOT NULL,
	span_id TEXT NOT NULL,
	parent_span_id TEXT,
	owner_user_id TEXT,
	conversation_id TEXT,
	submission_id TEXT,
	attributes TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS socratink_events_conversation ON socratink_events (conversation_id, at);
CREATE INDEX IF NOT EXISTS socratink_events_owner ON socratink_events (owner_user_id, at);
CREATE TABLE IF NOT EXISTS socratink_invites (
	code TEXT NOT NULL,
	user_id TEXT NOT NULL,
	created_at TEXT NOT NULL,
	PRIMARY KEY (code, user_id)
);`;

const insertEvent = (p: (n: number) => string) => `INSERT INTO socratink_events
	(id, at, name, trace_id, span_id, parent_span_id, owner_user_id, conversation_id, submission_id, attributes)
	VALUES (${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(p).join(', ')})`;
const insertInvite = (p: (n: number) => string) => `INSERT INTO socratink_invites (code, user_id, created_at)
	VALUES (${p(1)}, ${p(2)}, ${p(3)}) ON CONFLICT (code, user_id) DO NOTHING`;

function createTraceStore(target: DatabaseTarget): TraceStore {
	switch (target.kind) {
		case 'postgres': {
			const pool = sharedPostgresPool(target.connectionString);
			return createPostgresTraceStore({ query: (text, values) => pool.query(text, values), end: async () => {} });
		}
		case 'sqlite':
			return createSqliteTraceStore(target.filename);
		default: {
			const exhaustive: never = target;
			throw new Error(`Unexpected store target: ${JSON.stringify(exhaustive)}`);
		}
	}
}

function createPostgresTraceStore(client: AuthPgClient): TraceStore {
	const ensure = setupOnce(() => client.query(CREATE_SQL));
	const p = (n: number) => `$${n}`;
	return {
		async record(event) { await ensure(); await client.query(insertEvent(p), eventRow(event)); },
		async recordInvite(code, userId, at = new Date()) { await ensure(); await client.query(insertInvite(p), [code, userId, at.toISOString()]); },
		async close() { await client.end(); },
	};
}

export function createSqliteTraceStore(filename: string): TraceStore {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename, { timeout: 5000 });
	database.exec(CREATE_SQL);
	const p = (n: number) => `?${n}`;
	return {
		async record(event) { database.prepare(insertEvent(p)).run(...eventRow(event)); },
		async recordInvite(code, userId, at = new Date()) { database.prepare(insertInvite(p)).run(code, userId, at.toISOString()); },
		async close() { database.close(); },
	};
}

function eventRow(event: TraceEvent): (string | null)[] {
	const conversationId = event.conversationId ?? null;
	return [randomUUID(), (event.at ?? new Date()).toISOString(), event.name, event.traceId, event.spanId, event.parentSpanId ?? null,
		(conversationId && userIdFromConversationId(conversationId)) ?? null, conversationId, event.submissionId ?? null,
		JSON.stringify(event.attributes)];
}

export function traceRow(row: object): TraceRow {
	const value = row as Record<string, string | null>;
	return { id: value.id!, at: value.at!, name: value.name as TraceRow['name'], traceId: value.trace_id!, spanId: value.span_id!,
		...(value.parent_span_id ? { parentSpanId: value.parent_span_id } : {}),
		...(value.owner_user_id ? { ownerUserId: value.owner_user_id } : {}),
		...(value.conversation_id ? { conversationId: value.conversation_id } : {}),
		...(value.submission_id ? { submissionId: value.submission_id } : {}),
		attributes: JSON.parse(value.attributes!) as Record<string, unknown> };
}

let opened: TraceStore | undefined;

/** The app's one trace store, in the same database as the conversations. */
export function getTraceStore(): TraceStore {
	opened ??= createTraceStore(resolveDatabaseTarget(process.env));
	return opened;
}
