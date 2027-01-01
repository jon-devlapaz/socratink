import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { resolveDatabaseTarget, type DatabaseTarget } from '../config/database.ts';
import { sharedPostgresPool } from './postgres-pool.ts';
import type { AuthPgClient } from './auth-db.ts';
import { setupOnce } from './setup-once.ts';

/** One row per learner and room: the room lab's record of door tries, the answers of a try in progress and the
 * tutor session after a miss. The server owns it, so a pass, a miss and the day lock cannot be set from a page.
 * `version` counts writes: a write names the version it read, and loses when another tab wrote first. */
/** What one row holds: a question of the learner's own, kept to come back (ask-again.ts). Rows left by the library's gate (gone
 * 2026-12-31) hold its tries instead, which nothing reads. */
export type LabRecord = { tries?: unknown[]; kept?: { id: string; conversationId: string; submissionId: string; question: string; at: string; back: string } };

type Stored = { record: LabRecord; version: number };
export interface RoomLabStore {
	list(userId: string, mapId: string): Promise<Map<string, LabRecord>>;
	read(userId: string, mapId: string, roomId: string): Promise<Stored>;
	/** False when the row is no longer at `version`: nothing is written, and the caller reads again. */
	write(userId: string, mapId: string, roomId: string, record: LabRecord, version: number, at?: Date): Promise<boolean>;
	clear(userId: string, mapId: string, roomId: string): Promise<void>;
	close(): Promise<void>;
}

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS socratink_room_lab (
	user_id TEXT NOT NULL,
	map_id TEXT NOT NULL,
	room_id TEXT NOT NULL,
	version INTEGER NOT NULL,
	record TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (user_id, map_id, room_id)
);`;
type P = (n: number) => string;
const where = (p: P) => `user_id = ${p(1)} AND map_id = ${p(2)} AND room_id = ${p(3)}`;
const listSql = (p: P) => `SELECT room_id, record FROM socratink_room_lab WHERE user_id = ${p(1)} AND map_id = ${p(2)}`;
const readSql = (p: P) => `SELECT record, version FROM socratink_room_lab WHERE ${where(p)}`;
const clearSql = (p: P) => `DELETE FROM socratink_room_lab WHERE ${where(p)}`;
// A first write (version 0) inserts; a later one updates only the version it read. No row back means it lost.
const writeSql = (p: P) => `INSERT INTO socratink_room_lab (user_id, map_id, room_id, version, record, updated_at)
	VALUES (${p(1)}, ${p(2)}, ${p(3)}, 1, ${p(4)}, ${p(5)})
	ON CONFLICT (user_id, map_id, room_id) DO UPDATE SET version = socratink_room_lab.version + 1, record = excluded.record, updated_at = excluded.updated_at
	WHERE socratink_room_lab.version = ${p(6)}
	RETURNING version`;

const stored = (row: object | undefined): Stored => {
	const value = row as { record: string; version: number | string } | undefined;
	return value ? { record: JSON.parse(value.record) as LabRecord, version: Number(value.version) } : { record: { tries: [] }, version: 0 };
};

function records(rows: object[]): Map<string, LabRecord> {
	const entries = rows as { room_id: string; record: string }[];
	return new Map(entries.map(({ room_id, record }) => [room_id, JSON.parse(record) as LabRecord]));
}

function createPostgresRoomLabStore(client: AuthPgClient): RoomLabStore {
	const ensure = setupOnce(() => client.query(CREATE_SQL));
	const p: P = (n) => `$${n}`;
	return {
		async list(userId, mapId) { await ensure(); return records((await client.query(listSql(p), [userId, mapId])).rows); },
		async read(userId, mapId, roomId) { await ensure(); return stored((await client.query(readSql(p), [userId, mapId, roomId])).rows[0]); },
		async write(userId, mapId, roomId, record, version, at = new Date()) {
			await ensure();
			return (await client.query(writeSql(p), [userId, mapId, roomId, JSON.stringify(record), at.toISOString(), version])).rows.length === 1;
		},
		async clear(userId, mapId, roomId) { await ensure(); await client.query(clearSql(p), [userId, mapId, roomId]); },
		async close() { await client.end(); },
	};
}

export function createSqliteRoomLabStore(filename: string): RoomLabStore {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename, { timeout: 5000 });
	database.exec(CREATE_SQL);
	const p: P = (n) => `?${n}`;
	return {
		async list(userId, mapId) { return records(database.prepare(listSql(p)).all(userId, mapId)); },
		async read(userId, mapId, roomId) { return stored(database.prepare(readSql(p)).get(userId, mapId, roomId)); },
		async write(userId, mapId, roomId, record, version, at = new Date()) {
			return database.prepare(writeSql(p)).all(userId, mapId, roomId, JSON.stringify(record), at.toISOString(), version).length === 1;
		},
		async clear(userId, mapId, roomId) { database.prepare(clearSql(p)).run(userId, mapId, roomId); },
		async close() { database.close(); },
	};
}

export function createRoomLabStore(target: DatabaseTarget = resolveDatabaseTarget(process.env)): RoomLabStore {
	switch (target.kind) {
		case 'postgres': {
			const pool = sharedPostgresPool(target.connectionString);
			return createPostgresRoomLabStore({ query: (text, values) => pool.query(text, values), end: async () => {} });
		}
		case 'sqlite':
			return createSqliteRoomLabStore(target.filename);
		default: {
			const exhaustive: never = target;
			throw new Error(`Unexpected store target: ${JSON.stringify(exhaustive)}`);
		}
	}
}
