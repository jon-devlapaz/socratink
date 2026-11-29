import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DatabaseTarget } from '../config/database.ts';
import { userIdFromConversationId } from '../config/session.ts';
import type { SkillMap, StoredCheck } from '../learning/skill-map.ts';
import type { AuthPgClient } from './auth-db.ts';
import { sharedPostgresPool } from './postgres-pool.ts';
import { setupOnce } from './setup-once.ts';

/** Skill maps and their checks (#290). Maps keep every version. Checks are append-only:
 * no method updates or deletes one, and a replayed judgment of the same submission adds nothing.
 * Reads take the learner's id and guest aliases, as History does. Nothing here logs. */
export interface SkillMapStore {
	saveMap(conversationId: string, map: SkillMap, at: Date): Promise<void>;
	/** Every version, oldest first. */
	mapVersions(conversationId: string, ownerIds: readonly string[]): Promise<SkillMap[]>;
	/** True when the check was stored; false for a replay of a stored judgment. */
	appendCheck(conversationId: string, mapId: string, check: StoredCheck): Promise<boolean>;
	checks(conversationId: string, ownerIds: readonly string[]): Promise<StoredCheck[]>;
	close(): Promise<void>;
}

const MAPS_SQL = `CREATE TABLE IF NOT EXISTS socratink_maps (
	map_id TEXT NOT NULL,
	version INTEGER NOT NULL,
	owner_user_id TEXT NOT NULL,
	conversation_id TEXT NOT NULL,
	goal TEXT NOT NULL,
	target_level INTEGER NOT NULL,
	rooms_json TEXT NOT NULL,
	doors_json TEXT NOT NULL,
	other_branches_json TEXT,
	reason TEXT,
	created_at TEXT NOT NULL,
	PRIMARY KEY (map_id, version)
);
CREATE INDEX IF NOT EXISTS socratink_maps_conversation ON socratink_maps (conversation_id, version);`;

const checksSql = (id: string) => `CREATE TABLE IF NOT EXISTS socratink_checks (
	id ${id},
	map_id TEXT NOT NULL,
	room_id TEXT NOT NULL,
	owner_user_id TEXT NOT NULL,
	conversation_id TEXT NOT NULL,
	submission_id TEXT NOT NULL,
	judgment_sha256 TEXT NOT NULL,
	kind TEXT NOT NULL,
	unprompted INTEGER NOT NULL,
	aided INTEGER NOT NULL,
	result TEXT NOT NULL,
	response TEXT NOT NULL,
	reasoned INTEGER,
	confidence TEXT,
	misconception TEXT,
	turn INTEGER NOT NULL,
	at TEXT NOT NULL,
	UNIQUE (conversation_id, submission_id, room_id, judgment_sha256)
);
CREATE INDEX IF NOT EXISTS socratink_checks_owner_room ON socratink_checks (owner_user_id, room_id);
CREATE INDEX IF NOT EXISTS socratink_checks_conversation ON socratink_checks (conversation_id, id);`;

const POSTGRES_SETUP_SQL = `${MAPS_SQL}\n${checksSql('BIGSERIAL PRIMARY KEY')}`;
const SQLITE_SETUP_SQL = `${MAPS_SQL}\n${checksSql('INTEGER PRIMARY KEY AUTOINCREMENT')}`;

const MAP_COLUMNS = 'map_id, version, owner_user_id, conversation_id, goal, target_level, rooms_json, doors_json, other_branches_json, reason, created_at';
const CHECK_COLUMNS = 'map_id, room_id, owner_user_id, conversation_id, submission_id, judgment_sha256, kind, unprompted, aided, result, response, reasoned, confidence, misconception, turn, at';
const placeholders = (count: number, mark: (index: number) => string) =>
	Array.from({ length: count }, (_, index) => mark(index + 1)).join(', ');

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

export function createPostgresSkillMapStore(client: AuthPgClient): SkillMapStore {
	const ensure = setupOnce(() => client.query(POSTGRES_SETUP_SQL));
	const mark = (index: number) => `$${index}`;
	return {
		async saveMap(conversationId, map, at) {
			const row = mapRow(conversationId, map, at);
			await ensure();
			await client.query(`INSERT INTO socratink_maps (${MAP_COLUMNS}) VALUES (${placeholders(row.length, mark)})
				ON CONFLICT (map_id, version) DO NOTHING`, row);
		},
		async mapVersions(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			await ensure();
			const result = await client.query(`SELECT ${MAP_COLUMNS} FROM socratink_maps
				WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[]) ORDER BY version`, [conversationId, ownerIds]);
			return result.rows.map(readMap);
		},
		async appendCheck(conversationId, mapId, check) {
			const row = checkRow(conversationId, mapId, check);
			await ensure();
			const result = await client.query(`INSERT INTO socratink_checks (${CHECK_COLUMNS}) VALUES (${placeholders(row.length, mark)})
				ON CONFLICT (conversation_id, submission_id, room_id, judgment_sha256) DO NOTHING RETURNING id`, row);
			return result.rows.length === 1;
		},
		async checks(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			await ensure();
			const result = await client.query(`SELECT ${CHECK_COLUMNS} FROM socratink_checks
				WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[]) ORDER BY id`, [conversationId, ownerIds]);
			return result.rows.map(readCheck);
		},
		async close() { await client.end(); },
	};
}

export function createSqliteSkillMapStore(filename: string): SkillMapStore {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename);
	database.exec(SQLITE_SETUP_SQL);
	const mark = (index: number) => `?${index}`;
	const owners = (ownerIds: readonly string[]) => ownerIds.map(() => '?').join(', ');
	return {
		async saveMap(conversationId, map, at) {
			const row = mapRow(conversationId, map, at);
			database.prepare(`INSERT INTO socratink_maps (${MAP_COLUMNS}) VALUES (${placeholders(row.length, mark)})
				ON CONFLICT (map_id, version) DO NOTHING`).run(...row);
		},
		async mapVersions(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return database.prepare(`SELECT ${MAP_COLUMNS} FROM socratink_maps
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)}) ORDER BY version`)
				.all(conversationId, ...ownerIds).map(readMap);
		},
		async appendCheck(conversationId, mapId, check) {
			const row = checkRow(conversationId, mapId, check);
			const result = database.prepare(`INSERT INTO socratink_checks (${CHECK_COLUMNS}) VALUES (${placeholders(row.length, mark)})
				ON CONFLICT (conversation_id, submission_id, room_id, judgment_sha256) DO NOTHING`).run(...row);
			return Number(result.changes) === 1;
		},
		async checks(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return database.prepare(`SELECT ${CHECK_COLUMNS} FROM socratink_checks
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)}) ORDER BY id`)
				.all(conversationId, ...ownerIds).map(readCheck);
		},
		async close() { database.close(); },
	};
}

function owner(conversationId: string): string {
	const id = userIdFromConversationId(conversationId);
	if (!id) throw new Error('A skill map needs a conversation with an owner.');
	return id;
}

type SqlValue = string | number | null;

function mapRow(conversationId: string, map: SkillMap, at: Date): SqlValue[] {
	return [map.mapId, map.version, owner(conversationId), conversationId, map.goal, map.targetLevel,
		JSON.stringify(map.rooms), JSON.stringify(map.doors),
		map.otherBranches ? JSON.stringify(map.otherBranches) : null, map.reason ?? null, at.toISOString()];
}

function checkRow(conversationId: string, mapId: string, check: StoredCheck): SqlValue[] {
	const judgment = createHash('sha256').update(JSON.stringify([check.roomId, check.kind, check.unprompted,
		check.aided, check.result, check.response, check.reasoned ?? null, check.confidence ?? null,
		check.misconception ?? null])).digest('hex');
	const flag = (value: boolean | undefined) => value === undefined ? null : Number(value);
	return [mapId, check.roomId, owner(conversationId), conversationId, check.submissionId, judgment, check.kind,
		Number(check.unprompted), Number(check.aided), check.result, check.response, flag(check.reasoned),
		check.confidence ?? null, check.misconception ?? null, check.turn, check.at];
}

function readMap(value: object): SkillMap {
	const row = value as Record<string, string | number | null>;
	return {
		mapId: String(row.map_id),
		version: Number(row.version),
		goal: String(row.goal),
		targetLevel: Number(row.target_level) === 5 ? 5 : 4,
		rooms: JSON.parse(String(row.rooms_json)),
		doors: JSON.parse(String(row.doors_json)),
		...(row.other_branches_json ? { otherBranches: JSON.parse(String(row.other_branches_json)) } : {}),
		...(row.reason ? { reason: String(row.reason) } : {}),
	};
}

function readCheck(value: object): StoredCheck {
	const row = value as Record<string, string | number | null>;
	return {
		submissionId: String(row.submission_id),
		roomId: String(row.room_id),
		kind: String(row.kind) as StoredCheck['kind'],
		unprompted: Number(row.unprompted) === 1,
		aided: Number(row.aided) === 1,
		result: String(row.result) as StoredCheck['result'],
		response: String(row.response) as StoredCheck['response'],
		...(row.reasoned === null ? {} : { reasoned: Number(row.reasoned) === 1 }),
		...(row.confidence === null ? {} : { confidence: String(row.confidence) as 'sure' | 'unsure' }),
		...(row.misconception === null ? {} : { misconception: String(row.misconception) }),
		turn: Number(row.turn),
		at: String(row.at),
	};
}
