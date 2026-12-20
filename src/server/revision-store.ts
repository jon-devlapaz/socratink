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
 * from the learner's page, so a lost receipt is settled by sending the same id again, never by matching words. `writer`
 * is the signed-in learner who wrote it, which need not be the id that owns the conversation: reads go by writer, so a
 * guest id that later moves to another account takes none of these with it (Astra audit of PR 631). Words are kept
 * exactly as written. Learner data: never log a row. */
type Revision = { id: string; conversationId: string; submissionId: string; words: string; writer: string; at: string };
type NewRevision = { id: string; writer: string; conversationId: string; submissionId: string; words: string; at?: Date };

export interface RevisionStore {
	/** `same`: this id already holds these words for this answer and writer. `conflict`: it holds something else. */
	append(revision: NewRevision): Promise<'added' | 'same' | 'conflict'>;
	get(id: string): Promise<Revision | undefined>;
	/** How many revisions one answer has. */
	count(conversationId: string, submissionId: string): Promise<number>;
	/** Revisions of answers in these conversations written by these learner ids, oldest first. */
	list(conversationIds: readonly string[], writerIds: readonly string[]): Promise<Revision[]>;
	close(): Promise<void>;
}

const CREATE_SQL = [`CREATE TABLE IF NOT EXISTS socratink_answer_revisions (
	id TEXT PRIMARY KEY,
	writer_user_id TEXT NOT NULL,
	conversation_id TEXT NOT NULL,
	submission_id TEXT NOT NULL,
	words TEXT NOT NULL,
	created_at TEXT NOT NULL
)`, `CREATE INDEX IF NOT EXISTS socratink_answer_revisions_answer ON socratink_answer_revisions (conversation_id, submission_id)`];
type P = (n: number) => string;
const columns = 'id, writer_user_id, conversation_id, submission_id, words, created_at';
const insertSql = (p: P) => `INSERT INTO socratink_answer_revisions (${columns})
	VALUES (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}) ON CONFLICT (id) DO NOTHING RETURNING id`;
const byIdSql = (p: P) => `SELECT ${columns} FROM socratink_answer_revisions WHERE id = ${p(1)}`;
const countSql = (p: P) => `SELECT COUNT(*) AS n FROM socratink_answer_revisions WHERE conversation_id = ${p(1)} AND submission_id = ${p(2)}`;
const listSql = (conversations: string, writers: string) => `SELECT ${columns}
	FROM socratink_answer_revisions WHERE conversation_id IN (${conversations}) AND writer_user_id IN (${writers}) ORDER BY created_at, id`;

type Row = { id: string; writer_user_id: string; conversation_id: string; submission_id: string; words: string; created_at: string };
const revision = (row: object): Revision => {
	const { id, writer_user_id, conversation_id, submission_id, words, created_at } = row as Row;
	return { id, conversationId: conversation_id, submissionId: submission_id, words, writer: writer_user_id, at: created_at };
};

/** Whether a stored revision is this one again: same writer, answer and words. */
export function sameRevision(kept: Revision, wanted: Omit<NewRevision, 'at'>): boolean {
	return kept.writer === wanted.writer && kept.conversationId === wanted.conversationId && kept.submissionId === wanted.submissionId
		&& kept.words === wanted.words;
}

function outcome(added: boolean, existing: object | undefined, wanted: NewRevision): 'added' | 'same' | 'conflict' {
	if (added) return 'added';
	return existing && sameRevision(revision(existing), wanted) ? 'same' : 'conflict';
}

const values = (wanted: NewRevision) => [wanted.id, wanted.writer, wanted.conversationId, wanted.submissionId, wanted.words,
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
		async get(id) {
			await ensure();
			const row = (await client.query(byIdSql(p), [id])).rows[0];
			return row ? revision(row) : undefined;
		},
		async count(conversationId, submissionId) {
			await ensure();
			return Number(((await client.query(countSql(p), [conversationId, submissionId])).rows[0] as { n?: number | string } | undefined)?.n ?? 0);
		},
		async list(conversationIds, writerIds) {
			if (!conversationIds.length || !writerIds.length) return [];
			await ensure();
			const at = (offset: number, count: number) => Array.from({ length: count }, (_, index) => p(offset + index + 1)).join(', ');
			const sql = listSql(at(0, conversationIds.length), at(conversationIds.length, writerIds.length));
			return (await client.query(sql, [...conversationIds, ...writerIds])).rows.map(revision);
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
		async get(id) {
			const row = database.prepare(byIdSql(p)).get(id);
			return row ? revision(row) : undefined;
		},
		async count(conversationId, submissionId) {
			return Number((database.prepare(countSql(p)).get(conversationId, submissionId) as { n: number | bigint } | undefined)?.n ?? 0);
		},
		async list(conversationIds, writerIds) {
			if (!conversationIds.length || !writerIds.length) return [];
			const marks = (count: number) => Array.from({ length: count }, () => '?').join(', ');
			return database.prepare(listSql(marks(conversationIds.length), marks(writerIds.length))).all(...conversationIds, ...writerIds).map(revision);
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
