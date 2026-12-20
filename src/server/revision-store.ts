import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { resolveDatabaseTarget, type DatabaseTarget } from '../config/database.ts';
import { sharedPostgresPool } from './postgres-pool.ts';
import type { AuthPgClient } from './auth-db.ts';
import { setupOnce } from './setup-once.ts';

/** A learner's revision of one of their answers (Alpha 1, Jon's approval 2026-12-20): their new words, kept beside the
 * original conversation and submission, never in place of them. Rows are only ever added. No tutor turn is sent and no
 * grade, check, level or schedule reads this table: a revision after feedback is not independent work. The id comes
 * from the learner's page, so a lost receipt is settled by sending the same id again, never by matching words.
 * Learner data: never log a row. */
type Revision = { id: string; conversationId: string; submissionId: string; words: string; at: string };
type NewRevision = { id: string; owner: string; conversationId: string; submissionId: string; words: string; at?: Date };

export interface RevisionStore {
	/** `same`: this id already holds these words for this answer and learner. `conflict`: it holds something else. */
	append(revision: NewRevision): Promise<'added' | 'same' | 'conflict'>;
	/** Revisions of answers in these conversations, kept by these learner ids, oldest first. */
	list(conversationIds: readonly string[], ownerIds: readonly string[]): Promise<Revision[]>;
	close(): Promise<void>;
}

const CREATE_SQL = [`CREATE TABLE IF NOT EXISTS socratink_answer_revisions (
	id TEXT PRIMARY KEY,
	owner_user_id TEXT NOT NULL,
	conversation_id TEXT NOT NULL,
	submission_id TEXT NOT NULL,
	words TEXT NOT NULL,
	created_at TEXT NOT NULL
)`, `CREATE INDEX IF NOT EXISTS socratink_answer_revisions_answer ON socratink_answer_revisions (conversation_id, submission_id)`];
type P = (n: number) => string;
const insertSql = (p: P) => `INSERT INTO socratink_answer_revisions (id, owner_user_id, conversation_id, submission_id, words, created_at)
	VALUES (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}) ON CONFLICT (id) DO NOTHING RETURNING id`;
const byIdSql = (p: P) => `SELECT owner_user_id, conversation_id, submission_id, words FROM socratink_answer_revisions WHERE id = ${p(1)}`;
const listSql = (conversations: string, owners: string) => `SELECT id, conversation_id, submission_id, words, created_at
	FROM socratink_answer_revisions WHERE conversation_id IN (${conversations}) AND owner_user_id IN (${owners}) ORDER BY created_at, id`;

type Row = { id: string; conversation_id: string; submission_id: string; words: string; created_at: string };
const revision = (row: object): Revision => {
	const { id, conversation_id, submission_id, words, created_at } = row as Row;
	return { id, conversationId: conversation_id, submissionId: submission_id, words, at: created_at };
};

function outcome(added: boolean, existing: object | undefined, wanted: NewRevision): 'added' | 'same' | 'conflict' {
	if (added) return 'added';
	const row = existing as { owner_user_id: string; conversation_id: string; submission_id: string; words: string } | undefined;
	return row && row.owner_user_id === wanted.owner && row.conversation_id === wanted.conversationId
		&& row.submission_id === wanted.submissionId && row.words === wanted.words ? 'same' : 'conflict';
}

const values = (wanted: NewRevision) => [wanted.id, wanted.owner, wanted.conversationId, wanted.submissionId, wanted.words,
	(wanted.at ?? new Date()).toISOString()];

function createPostgresRevisionStore(client: AuthPgClient): RevisionStore {
	const ensure = setupOnce(async () => { for (const sql of CREATE_SQL) await client.query(sql); });
	const p: P = (n) => `$${n}`;
	return {
		async append(wanted) {
			await ensure();
			const added = (await client.query(insertSql(p), values(wanted))).rows.length === 1;
			return outcome(added, added ? undefined : (await client.query(byIdSql(p), [wanted.id])).rows[0], wanted);
		},
		async list(conversationIds, ownerIds) {
			if (!conversationIds.length || !ownerIds.length) return [];
			await ensure();
			const at = (offset: number, count: number) => Array.from({ length: count }, (_, index) => p(offset + index + 1)).join(', ');
			const sql = listSql(at(0, conversationIds.length), at(conversationIds.length, ownerIds.length));
			return (await client.query(sql, [...conversationIds, ...ownerIds])).rows.map(revision);
		},
		async close() { await client.end(); },
	};
}

export function createSqliteRevisionStore(filename: string): RevisionStore {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename);
	for (const sql of CREATE_SQL) database.exec(sql);
	const p: P = (n) => `?${n}`;
	return {
		async append(wanted) {
			const added = database.prepare(insertSql(p)).all(...values(wanted)).length === 1;
			return outcome(added, added ? undefined : database.prepare(byIdSql(p)).get(wanted.id), wanted);
		},
		async list(conversationIds, ownerIds) {
			if (!conversationIds.length || !ownerIds.length) return [];
			const marks = (count: number) => Array.from({ length: count }, () => '?').join(', ');
			return database.prepare(listSql(marks(conversationIds.length), marks(ownerIds.length))).all(...conversationIds, ...ownerIds).map(revision);
		},
		async close() { database.close(); },
	};
}

export function createRevisionStore(target: DatabaseTarget = resolveDatabaseTarget(process.env)): RevisionStore {
	switch (target.kind) {
		case 'postgres': {
			const pool = sharedPostgresPool(target.connectionString);
			return createPostgresRevisionStore({ query: (text, values) => pool.query(text, values), end: async () => {} });
		}
		case 'sqlite':
			return createSqliteRevisionStore(target.filename);
		default: {
			const exhaustive: never = target;
			throw new Error(`Unexpected store target: ${JSON.stringify(exhaustive)}`);
		}
	}
}
