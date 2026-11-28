import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type pg from 'pg';
import type { DatabaseTarget } from '../config/database.ts';
import { conversationTitle, type ConversationSummary } from '../config/conversations.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { sharedPostgresPool } from './postgres-pool.ts';
import type { HistoryAdmission, HistoryAdmissions } from './durable/history-admission.ts';
import { reportFailure } from './logging.ts';
import { setupOnce } from './setup-once.ts';

export interface ConversationIndex {
	recordAdmitted(conversationId: string, text: string, at?: Date): Promise<void>;
	/** Newest first, for a learner and their guest aliases. */
	list(ownerIds: readonly string[]): Promise<ConversationSummary[]>;
	close(): Promise<void>;
}

type IdRow = { id: string };
type SummaryRow = IdRow & { title: string; updated_at: string };
type IndexPgClient = {
	query<Row extends object>(sql: string, values?: unknown[]): Promise<Pick<pg.QueryResult<Row>, 'rows' | 'rowCount'>>;
	end(): Promise<void>;
};

type RecoveryIndex = ConversationIndex & {
	touch(id: string, at: Date): Promise<boolean>;
	indexedIds(ownerIds: readonly string[]): Promise<string[]>;
	restore(admission: HistoryAdmission): Promise<void>;
};

export const conversationListLimit = 50;

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS socratink_conversations (
	id TEXT PRIMARY KEY,
	owner_user_id TEXT NOT NULL,
	title TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS socratink_conversations_owner
	ON socratink_conversations (owner_user_id, updated_at DESC);`;

const POSTGRES_INSERT = `INSERT INTO socratink_conversations (id, owner_user_id, title, created_at, updated_at)
VALUES ($1, $2, $3, $4, $4) ON CONFLICT (id)`;
const POSTGRES_OWNERS = 'FROM socratink_conversations WHERE owner_user_id = ANY($1::text[])';
const SQLITE_INSERT = `INSERT INTO socratink_conversations (id, owner_user_id, title, created_at, updated_at)
VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id)`;

export function createConversationIndex(target: DatabaseTarget, admissions?: HistoryAdmissions): ConversationIndex {
	const index = target.kind === 'sqlite' ? createSqliteConversationIndex(target.filename) : postgresIndex(target.connectionString);
	if (!admissions) return index;
	return {
		...index,
		async recordAdmitted(id, text, at = new Date()) {
			if (await index.touch(id, at)) return;
			const first = await admissions.first(id);
			await index.recordAdmitted(id, first?.text ?? text, at);
		},
		async list(ownerIds) {
			if (ownerIds.length > 0) {
				try {
					const missing = await admissions.missing(ownerIds, await index.indexedIds(ownerIds));
					for (const admission of missing) {
						await index.restore(admission).catch(() => reportFailure('conversation_index_failed'));
					}
				} catch {
					reportFailure('conversation_index_failed');
				}
			}
			return index.list(ownerIds);
		},
	};
}

function postgresIndex(connectionString: string): RecoveryIndex {
	const pool = sharedPostgresPool(connectionString);
	return createPostgresConversationIndex({ query: (text, values) => pool.query(text, values), end: async () => {} });
}

export function createPostgresConversationIndex(client: IndexPgClient): RecoveryIndex {
	const ensure = setupOnce(() => client.query(CREATE_SQL));
	return {
		async recordAdmitted(conversationId, text, at = new Date()) {
			const row = admittedRow(conversationId, text, at);
			if (!row) return;
			await ensure();
			await client.query(`${POSTGRES_INSERT} DO UPDATE SET updated_at = EXCLUDED.updated_at`, row);
		},
		async list(ownerIds) {
			if (ownerIds.length === 0) return [];
			await ensure();
			const result = await client.query<SummaryRow>(`SELECT id, title, updated_at ${POSTGRES_OWNERS} ORDER BY updated_at DESC LIMIT $2`,
				[ownerIds, conversationListLimit]);
			return result.rows.map(summary);
		},
		async touch(id, at) {
			await ensure();
			return (await client.query('UPDATE socratink_conversations SET updated_at=$2 WHERE id=$1', [id, at.toISOString()])).rowCount === 1;
		},
		async indexedIds(ownerIds) {
			await ensure();
			return (await client.query<IdRow>(`SELECT id ${POSTGRES_OWNERS}`, [ownerIds])).rows.map(({ id }) => id);
		},
		async restore({ id, text, at }) {
			const row = admittedRow(id, text, at);
			if (!row) return;
			await ensure();
			await client.query(`${POSTGRES_INSERT} DO NOTHING`, row);
		},
		async close() { await client.end(); },
	};
}

export function createSqliteConversationIndex(filename: string): RecoveryIndex {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename);
	database.exec(CREATE_SQL);
	const ownersSql = (ownerIds: readonly string[]) =>
		`FROM socratink_conversations WHERE owner_user_id IN (${ownerIds.map(() => '?').join(', ')})`;
	return {
		async recordAdmitted(conversationId, text, at = new Date()) {
			const row = admittedRow(conversationId, text, at);
			if (row) database.prepare(`${SQLITE_INSERT} DO UPDATE SET updated_at = excluded.updated_at`).run(...row);
		},
		async list(ownerIds) {
			if (ownerIds.length === 0) return [];
			return database.prepare(`SELECT id, title, updated_at ${ownersSql(ownerIds)} ORDER BY updated_at DESC LIMIT ?`)
				.all(...ownerIds, conversationListLimit).map((row) => summary(row as SummaryRow));
		},
		async touch(id, at) {
			return database.prepare('UPDATE socratink_conversations SET updated_at=? WHERE id=?').run(at.toISOString(), id).changes === 1;
		},
		async indexedIds(ownerIds) {
			return database.prepare(`SELECT id ${ownersSql(ownerIds)}`).all(...ownerIds).map(({ id }) => id as string);
		},
		async restore({ id, text, at }) {
			const row = admittedRow(id, text, at);
			if (row) database.prepare(`${SQLITE_INSERT} DO NOTHING`).run(...row);
		},
		async close() { database.close(); },
	};
}

function admittedRow(conversationId: string, text: string, at: Date): [string, string, string, string] | undefined {
	const owner = userIdFromConversationId(conversationId);
	const title = conversationTitle(text);
	return owner && title ? [conversationId, owner, title, at.toISOString()] : undefined;
}

function summary({ id, title, updated_at: updatedAt }: SummaryRow): ConversationSummary {
	return { id, title, updatedAt };
}
