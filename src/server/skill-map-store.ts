import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DatabaseTarget } from '../config/database.ts';
import { userIdFromConversationId } from '../config/session.ts';
import type { Check, SkillMap } from '../learning/skill-map.ts';
import type { AuthPgClient } from './auth-db.ts';
import { sharedPostgresPool } from './postgres-pool.ts';
import { setupOnce } from './setup-once.ts';

/** Skill maps and the checks that move their levels, outside the conversation's
 * durable data so History, re-checks and evals read one source. Map versions are
 * kept. Checks are append-only: app code never updates or deletes one. A new tool call
 * judging a stored submission and room is a correction, stored beside the first and read
 * after it, so `deriveMap` lets it win. Rows are learner data: never log them. */
export interface SkillMapStore {
	/** False when that version already exists, as when two tabs re-draw at once. */
	saveMap(conversationId: string, map: SkillMap, at?: Date): Promise<boolean>;
	/** The latest version, read for the learner and their guest aliases. */
	latestMap(conversationId: string, ownerIds: readonly string[]): Promise<SkillMap | undefined>;
	/** False when this tool call's judgment of this room is stored: a replayed call writes nothing. */
	recordCheck(conversationId: string, check: Check): Promise<boolean>;
	/** By turn, then in the order stored; read for the learner and their guest aliases. */
	checks(conversationId: string, ownerIds: readonly string[]): Promise<Check[]>;
	close(): Promise<void>;
}

const createSql = (sequence: string) => `CREATE TABLE IF NOT EXISTS socratink_maps (
	conversation_id TEXT NOT NULL,
	version INTEGER NOT NULL,
	owner_user_id TEXT NOT NULL,
	map TEXT NOT NULL,
	created_at TEXT NOT NULL,
	PRIMARY KEY (conversation_id, version)
);
CREATE TABLE IF NOT EXISTS socratink_checks (
	seq ${sequence},
	conversation_id TEXT NOT NULL,
	submission_id TEXT NOT NULL,
	room_id TEXT NOT NULL,
	call_id TEXT NOT NULL,
	owner_user_id TEXT NOT NULL,
	turn INTEGER NOT NULL,
	at TEXT NOT NULL,
	check_json TEXT NOT NULL,
	UNIQUE (conversation_id, submission_id, room_id, call_id)
);
CREATE INDEX IF NOT EXISTS socratink_checks_owner_room ON socratink_checks (owner_user_id, room_id);`;

const POSTGRES = {
	saveMap: `INSERT INTO socratink_maps (conversation_id, version, owner_user_id, map, created_at)
VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING 1`,
	latestMap: `SELECT map FROM socratink_maps WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])
ORDER BY version DESC LIMIT 1`,
	recordCheck: `INSERT INTO socratink_checks (conversation_id, submission_id, room_id, call_id, owner_user_id, turn, at, check_json)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING 1`,
	checks: `SELECT check_json FROM socratink_checks WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])
ORDER BY turn, seq`,
};

export function createSkillMapStore(target: DatabaseTarget): SkillMapStore {
	switch (target.kind) {
		case 'postgres': {
			const pool = sharedPostgresPool(target.connectionString);
			return createPostgresSkillMapStore({ query: (text, values) => pool.query(text, values), end: async () => {} });
		}
		case 'sqlite':
			return createSqliteSkillMapStore(target.filename);
		default: {
			const exhaustive: never = target;
			throw new Error(`Unexpected store target: ${JSON.stringify(exhaustive)}`);
		}
	}
}

function createPostgresSkillMapStore(client: AuthPgClient): SkillMapStore {
	const ensure = setupOnce(() => client.query(createSql('BIGSERIAL PRIMARY KEY')));
	return {
		async saveMap(conversationId, map, at = new Date()) {
			const owner = ownerOf(conversationId);
			await ensure();
			const result = await client.query(POSTGRES.saveMap, [conversationId, map.version, owner, JSON.stringify(map), at.toISOString()]);
			return result.rows.length === 1;
		},
		async latestMap(conversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			await ensure();
			const row = (await client.query(POSTGRES.latestMap, [conversationId, ownerIds])).rows[0] as { map: string } | undefined;
			return row ? JSON.parse(row.map) as SkillMap : undefined;
		},
		async recordCheck(conversationId, check) {
			const owner = ownerOf(conversationId);
			await ensure();
			const result = await client.query(POSTGRES.recordCheck, checkRow(conversationId, owner, check));
			return result.rows.length === 1;
		},
		async checks(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			await ensure();
			return (await client.query(POSTGRES.checks, [conversationId, ownerIds])).rows.map(parseCheck);
		},
		async close() { await client.end(); },
	};
}

export function createSqliteSkillMapStore(filename: string): SkillMapStore {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename);
	database.exec(createSql('INTEGER PRIMARY KEY AUTOINCREMENT'));
	const owners = (ownerIds: readonly string[]) => ownerIds.map(() => '?').join(', ');
	return {
		async saveMap(conversationId, map, at = new Date()) {
			const result = database.prepare(`INSERT INTO socratink_maps (conversation_id, version, owner_user_id, map, created_at)
				VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
				.run(conversationId, map.version, ownerOf(conversationId), JSON.stringify(map), at.toISOString());
			return result.changes === 1;
		},
		async latestMap(conversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			const row = database.prepare(`SELECT map FROM socratink_maps
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)}) ORDER BY version DESC LIMIT 1`)
				.get(conversationId, ...ownerIds) as { map: string } | undefined;
			return row ? JSON.parse(row.map) as SkillMap : undefined;
		},
		async recordCheck(conversationId, check) {
			const result = database.prepare(`INSERT INTO socratink_checks
				(conversation_id, submission_id, room_id, call_id, owner_user_id, turn, at, check_json)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
				.run(...checkRow(conversationId, ownerOf(conversationId), check));
			return result.changes === 1;
		},
		async checks(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return database.prepare(`SELECT check_json FROM socratink_checks
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)}) ORDER BY turn, seq`)
				.all(conversationId, ...ownerIds).map(parseCheck);
		},
		async close() { database.close(); },
	};
}

function ownerOf(conversationId: string): string {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) throw new Error('A skill map needs a conversation id that names its owner.');
	return owner;
}

function checkRow(conversationId: string, owner: string, check: Check): [string, string, string, string, string, number, string, string] {
	return [conversationId, check.submissionId, check.roomId, check.callId, owner, check.turn, check.at, JSON.stringify(check)];
}

function parseCheck(row: object): Check {
	return JSON.parse((row as { check_json: string }).check_json) as Check;
}
