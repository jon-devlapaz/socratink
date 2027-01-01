import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DatabaseTarget } from '../config/database.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { pageRoomOf, unkept, type Check, type SkillMap } from '../learning/skill-map.ts';
import { curatedAtHome, curatedForMap, placementRooms, type Curated } from '../learning/curated-maps.ts';
import { curatedHomeTopic, suggestedStart, type PlacementMark } from '../learning/placement-view.ts';
import { listingOf, mapTitle, mapView, startedRoom, type MapListing, type RoomStart } from '../learning/skill-map-view.ts';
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
	/** False when this tool call's judgment of this room is stored: a replayed call writes nothing. False too when the map
	 * already holds this later check of the room, or one after it, from any of its conversations: each later check has one result. `ownerIds` are the ids those are read under, by default
	 * the conversation's owner and the map's; with none, such a check stores nothing. `first` is for the one first answer of a
	 * page room: false when any of the map's conversations already holds a check of the room. */
	recordCheck(conversationId: string, check: Check, ownerIds?: readonly string[], first?: boolean): Promise<boolean>;
	/** By turn, then in the order stored; read for the learner and their guest aliases. */
	checks(conversationId: string, ownerIds: readonly string[]): Promise<Check[]>;
	/** Starts `conversationId` on the map `mapConversationId` belongs to, at `roomId` (saved maps,
	 * slice B). False when the conversation already has a link. A link to a linked conversation goes
	 * to that conversation's map, so every link names a map's own conversation. */
	linkMap(conversationId: string, mapConversationId: string, roomId: string, at?: Date, mode?: VisitMode): Promise<boolean>;
	/** What a linked conversation opened as, stored once with its link. None for a conversation with no link, or one linked before modes were stored. */
	linkMode(conversationId: string, ownerIds: readonly string[]): Promise<VisitMode | undefined>;
	/** Which of these conversations are linked room visits, and what each opened as (undefined for one linked before modes were stored). One read, for History. */
	linkModes(conversationIds: readonly string[], ownerIds: readonly string[]): Promise<Map<string, VisitMode | undefined>>;
	/** Which of these conversations drew or saved a map of their own (typed topics and library maps alike), leaving out one its learner
	 * has not kept (`unkept`). One read, for History. */
	drawnMaps(conversationIds: readonly string[], ownerIds: readonly string[]): Promise<Set<string>>;
	/** The room a linked conversation was started at, if it was linked. */
	linkedRoom(conversationId: string, ownerIds: readonly string[]): Promise<string | undefined>;
	/** The conversation that owns the map this conversation works on: itself unless it was linked. */
	mapHome(conversationId: string, ownerIds: readonly string[]): Promise<string>;
	/** Checks in map turn order, including door tries taken after linked practice.
	 * Ids and turns of linked conversations are made distinct so `deriveMap` reads one ordered run.
	 * For deriving a map only: store checks with `recordCheck` under their own conversation. */
	mapChecks(mapConversationId: string, ownerIds: readonly string[]): Promise<Check[]>;
	/** The map's own conversation, then each linked one in the order they were linked: the order `mapChecks` reads. */
	mapConversations(mapConversationId: string, ownerIds: readonly string[]): Promise<string[]>;
	/** Each conversation linked to the map, the room it started at and when, in the order they were linked. */
	mapLinks(mapConversationId: string, ownerIds: readonly string[]): Promise<MapLink[]>;
	/** One row per map (a conversation that drew one, never a linked one) of the learner and their
	 * guest aliases, latest activity first: the newest map version or answer, practice answers included. */
	listMaps(ownerIds: readonly string[], now?: number): Promise<MapListing[]>;
	/** The learner's own name for a map and whether they archived it (My maps). None until they change one. */
	mapName(mapConversationId: string, ownerIds: readonly string[]): Promise<MapName | undefined>;
	/** Replaces the learner's name and archive state for the map at `mapConversationId`. */
	saveMapName(mapConversationId: string, name: MapName, at?: Date): Promise<void>;
	/** Where the learner said they will use the map (their own words), so the tutor draws examples from that world. None until they say. */
	mapUse(mapConversationId: string, ownerIds: readonly string[]): Promise<string | undefined>;
	/** Replaces the learner's words for where they will use the map at `mapConversationId`. */
	saveMapUse(mapConversationId: string, use: string, at?: Date): Promise<void>;
	close(): Promise<void>;
}

/** `title` undefined keeps the map's own title. An archived map leaves the main list, and nothing is deleted. */
type MapName = { title?: string; archived: boolean };

/** What a room visit is, decided by the server when the visit opens and never changed after (Jon, 2026-12-18: practice never
 * changes the schedule, the level or the credit). `study`: the room has no check to come. `practice`: its check is still
 * ahead. `due`: its check time has come. Answers in a practice visit store no check (skill-map-judge.ts). */
export type VisitMode = 'study' | 'practice' | 'due';
const visitModes: readonly string[] = ['study', 'practice', 'due'];
const parseMode = (mode: string | null | undefined): VisitMode | undefined => mode && visitModes.includes(mode) ? mode as VisitMode : undefined;

/** A conversation started on a map at a room: Start with, Practice, or one of Home's keys. */
export type MapLink = RoomStart & { conversationId: string; mode?: VisitMode };

const mapListLimit = 50;

/** Turns of the n-th linked conversation start at n times this, after every earlier one. */
const linkedTurnSpan = 1_000_000;
/** A separate sitting starts beyond the three-turn chat reveal window (skill-map.ts).
 * Time and room still decide whether earlier help holds across sessions. */
const doorTurnGap = 4;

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
CREATE INDEX IF NOT EXISTS socratink_checks_owner_room ON socratink_checks (owner_user_id, room_id);
CREATE TABLE IF NOT EXISTS socratink_map_links (
	conversation_id TEXT PRIMARY KEY,
	map_conversation_id TEXT NOT NULL,
	owner_user_id TEXT NOT NULL,
	room_id TEXT NOT NULL,
	created_at TEXT NOT NULL,
	mode TEXT
);
CREATE INDEX IF NOT EXISTS socratink_map_links_map ON socratink_map_links (map_conversation_id);
CREATE TABLE IF NOT EXISTS socratink_map_names (
	conversation_id TEXT PRIMARY KEY,
	owner_user_id TEXT NOT NULL,
	title TEXT,
	archived INTEGER NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS socratink_map_uses (
	conversation_id TEXT PRIMARY KEY,
	owner_user_id TEXT NOT NULL,
	use_text TEXT NOT NULL,
	updated_at TEXT NOT NULL
);`;

/** Leaves out a map whose latest version is one its learner has not kept. The stored text is searched: inside a JSON string the quotes are
 * escaped, so only the map's own field matches. */
const notUnkept = `NOT EXISTS (SELECT 1 FROM socratink_maps latest WHERE latest.conversation_id = maps.conversation_id AND latest.map LIKE '%"kept":null%'
	AND latest.version = (SELECT MAX(version) FROM socratink_maps WHERE conversation_id = maps.conversation_id))`;

const POSTGRES = {
	saveMap: `INSERT INTO socratink_maps (conversation_id, version, owner_user_id, map, created_at)
VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING 1`,
	latestMap: `SELECT map FROM socratink_maps WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])
ORDER BY version DESC LIMIT 1`,
	recordCheck: `INSERT INTO socratink_checks (conversation_id, submission_id, room_id, call_id, owner_user_id, turn, at, check_json)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING 1`,
	lockLater: 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
	// The count is read from the stored text: a cast to JSON fails on a NUL in a learner's words. Inside a JSON string
	// the quotes are escaped, so only the check's own field matches.
	recordLater: `INSERT INTO socratink_checks (conversation_id, submission_id, room_id, call_id, owner_user_id, turn, at, check_json)
SELECT $1, $2, $3, $4, $5, $6::integer, $7, $8 WHERE NOT EXISTS (SELECT 1 FROM socratink_checks
	WHERE room_id = $3 AND owner_user_id = ANY($9::text[]) AND COALESCE(substring(check_json from '"later":([0-9]+)')::int, -1) >= $11
	AND (conversation_id = $10 OR conversation_id IN (SELECT conversation_id FROM socratink_map_links
		WHERE map_conversation_id = $10 AND owner_user_id = ANY($9::text[]))))
ON CONFLICT DO NOTHING RETURNING 1`,
	checks: `SELECT check_json FROM socratink_checks WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])
ORDER BY turn, seq`,
	linkMap: `INSERT INTO socratink_map_links (conversation_id, map_conversation_id, owner_user_id, room_id, created_at, mode)
VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING 1`,
	linkMode: `SELECT mode FROM socratink_map_links WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])`,
	mapHome: `SELECT map_conversation_id FROM socratink_map_links WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])`,
	linkedRoom: `SELECT room_id FROM socratink_map_links WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])`,
	linkModes: `SELECT conversation_id, mode FROM socratink_map_links WHERE conversation_id = ANY($1::text[]) AND owner_user_id = ANY($2::text[])`,
	drawnMaps: `SELECT DISTINCT conversation_id FROM socratink_maps maps WHERE conversation_id = ANY($1::text[]) AND owner_user_id = ANY($2::text[]) AND ${notUnkept}`,
	links: `SELECT conversation_id, room_id, created_at, mode FROM socratink_map_links WHERE map_conversation_id = $1 AND owner_user_id = ANY($2::text[])
ORDER BY created_at, conversation_id`,
	homes: `SELECT conversation_id, MAX(created_at) AS drawn_at FROM socratink_maps WHERE owner_user_id = ANY($1::text[])
GROUP BY conversation_id`,
	mapName: `SELECT title, archived FROM socratink_map_names WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])`,
	saveMapName: `INSERT INTO socratink_map_names (conversation_id, owner_user_id, title, archived, updated_at) VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (conversation_id) DO UPDATE SET title = excluded.title, archived = excluded.archived, updated_at = excluded.updated_at`,
	mapUse: `SELECT use_text FROM socratink_map_uses WHERE conversation_id = $1 AND owner_user_id = ANY($2::text[])`,
	saveMapUse: `INSERT INTO socratink_map_uses (conversation_id, owner_user_id, use_text, updated_at) VALUES ($1, $2, $3, $4)
ON CONFLICT (conversation_id) DO UPDATE SET use_text = excluded.use_text, updated_at = excluded.updated_at`,
};

export function createSkillMapStore(target: DatabaseTarget): SkillMapStore {
	switch (target.kind) {
		case 'postgres': {
			const pool = sharedPostgresPool(target.connectionString);
			return createPostgresSkillMapStore({ query: (text, values) => pool.query(text, values), end: async () => {} }, async (work) => {
				const client = await pool.connect();
				try {
					await client.query('BEGIN');
					const value = await work(client);
					await client.query('COMMIT');
					return value;
				} catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
				finally { client.release(); }
			});
		}
		case 'sqlite':
			return createSqliteSkillMapStore(target.filename);
		default: {
			const exhaustive: never = target;
			throw new Error(`Unexpected store target: ${JSON.stringify(exhaustive)}`);
		}
	}
}

/** Runs its queries in one transaction on one connection. */
type InTransaction = <T>(work: (client: Pick<AuthPgClient, 'query'>) => Promise<T>) => Promise<T>;

function createPostgresSkillMapStore(client: AuthPgClient, inTransaction: InTransaction): SkillMapStore {
	// A links table made before visits had a mode gets the column. Its old rows keep no mode.
	const ensure = setupOnce(async () => {
		await client.query(createSql('BIGSERIAL PRIMARY KEY'));
		await client.query('ALTER TABLE socratink_map_links ADD COLUMN IF NOT EXISTS mode TEXT');
	});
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
		async recordCheck(conversationId, check, ownerIds, first) {
			const owner = ownerOf(conversationId);
			await ensure();
			const row = checkRow(conversationId, owner, check);
			const from = onceFrom(check, first);
			if (from === undefined) return (await client.query(POSTGRES.recordCheck, row)).rows.length === 1;
			if (ownerIds?.length === 0) return false;
			const home = await this.mapHome(conversationId, ownerIds ?? [owner]);
			const readers = ownerIds ?? mapOwners(owner, home);
			// Two inserts at once do not see each other, so they take turns. The lock is its own statement: the insert after
			// it then reads what the one before stored.
			return inTransaction(async (turn) => {
				await turn.query(POSTGRES.lockLater, [`socratink_checks:later:${home}:${check.roomId}`]);
				return (await turn.query(POSTGRES.recordLater, [...row, readers, home, from])).rows.length === 1;
			});
		},
		async checks(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			await ensure();
			return (await client.query(POSTGRES.checks, [conversationId, ownerIds])).rows.map(parseCheck);
		},
		async linkMap(conversationId, mapConversationId, roomId, at = new Date(), mode) {
			const owner = ownerOf(conversationId);
			const home = await this.mapHome(mapConversationId, mapOwners(owner, mapConversationId));
			const result = await client.query(POSTGRES.linkMap, [conversationId, home, owner, roomId, at.toISOString(), mode ?? null]);
			return result.rows.length === 1;
		},
		async linkMode(conversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			await ensure();
			return parseMode(((await client.query(POSTGRES.linkMode, [conversationId, ownerIds])).rows[0] as { mode: string | null } | undefined)?.mode);
		},
		async linkModes(conversationIds, ownerIds) {
			if (conversationIds.length === 0 || ownerIds.length === 0) return new Map();
			await ensure();
			return modesOf((await client.query(POSTGRES.linkModes, [conversationIds, ownerIds])).rows as ModeRow[]);
		},
		async drawnMaps(conversationIds, ownerIds) {
			if (conversationIds.length === 0 || ownerIds.length === 0) return new Set();
			await ensure();
			return new Set(((await client.query(POSTGRES.drawnMaps, [conversationIds, ownerIds])).rows as { conversation_id: string }[]).map((row) => row.conversation_id));
		},
		async linkedRoom(conversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			await ensure();
			const row = (await client.query(POSTGRES.linkedRoom, [conversationId, ownerIds])).rows[0] as { room_id: string } | undefined;
			return row?.room_id;
		},
		async mapHome(conversationId, ownerIds) {
			if (ownerIds.length === 0) return conversationId;
			await ensure();
			const row = (await client.query(POSTGRES.mapHome, [conversationId, ownerIds])).rows[0] as { map_conversation_id: string } | undefined;
			return row?.map_conversation_id ?? conversationId;
		},
		async mapChecks(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return joinChecks(await this.mapConversations(mapConversationId, ownerIds), (id) => this.checks(id, ownerIds));
		},
		async mapConversations(mapConversationId, ownerIds) {
			return [mapConversationId, ...(await this.mapLinks(mapConversationId, ownerIds)).map((link) => link.conversationId)];
		},
		async mapLinks(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			await ensure();
			return (await client.query(POSTGRES.links, [mapConversationId, ownerIds])).rows.map((row) => parseLink(row as LinkRow));
		},
		async listMaps(ownerIds, now = Date.now()) {
			if (ownerIds.length === 0) return [];
			await ensure();
			return listings(this, (await client.query(POSTGRES.homes, [ownerIds])).rows as Home[], ownerIds, now);
		},
		async mapName(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			await ensure();
			return parseName((await client.query(POSTGRES.mapName, [mapConversationId, ownerIds])).rows[0]);
		},
		async saveMapName(mapConversationId, name, at = new Date()) {
			await ensure();
			await client.query(POSTGRES.saveMapName, nameRow(mapConversationId, name, at));
		},
		async mapUse(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			await ensure();
			const row = (await client.query(POSTGRES.mapUse, [mapConversationId, ownerIds])).rows[0] as { use_text: string } | undefined;
			return row?.use_text;
		},
		async saveMapUse(mapConversationId, use, at = new Date()) {
			await ensure();
			await client.query(POSTGRES.saveMapUse, [mapConversationId, ownerOf(mapConversationId), use, at.toISOString()]);
		},
		async close() { await client.end(); },
	};
}

export function createSqliteSkillMapStore(filename: string): SkillMapStore {
	if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
	// Another process can hold the file for a moment (a journey seeds checks while the app writes): wait, do not fail as locked.
	const database = new DatabaseSync(filename, { timeout: 5000 });
	database.exec(createSql('INTEGER PRIMARY KEY AUTOINCREMENT'));
	// A links table made before visits had a mode gets the column. Its old rows keep no mode.
	if (!database.prepare('PRAGMA table_info(socratink_map_links)').all().some((column) => column.name === 'mode')) {
		database.exec('ALTER TABLE socratink_map_links ADD COLUMN mode TEXT');
	}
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
		async recordCheck(conversationId, check, ownerIds, first) {
			const owner = ownerOf(conversationId);
			const row = checkRow(conversationId, owner, check);
			const from = onceFrom(check, first);
			if (from === undefined) return database.prepare(`INSERT INTO socratink_checks
				(conversation_id, submission_id, room_id, call_id, owner_user_id, turn, at, check_json)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).run(...row).changes === 1;
			if (ownerIds?.length === 0) return false;
			const home = await this.mapHome(conversationId, ownerIds ?? [owner]);
			const readers = ownerIds ?? mapOwners(owner, home);
			return database.prepare(`INSERT INTO socratink_checks
				(conversation_id, submission_id, room_id, call_id, owner_user_id, turn, at, check_json)
				SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM socratink_checks
					WHERE room_id = ? AND owner_user_id IN (${owners(readers)}) AND COALESCE(json_extract(check_json, '$.later'), -1) >= ?
					AND (conversation_id = ? OR conversation_id IN (SELECT conversation_id FROM socratink_map_links
						WHERE map_conversation_id = ? AND owner_user_id IN (${owners(readers)}))))
				ON CONFLICT DO NOTHING`)
				.run(...row, check.roomId, ...readers, from, home, home, ...readers).changes === 1;
		},
		async checks(conversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return database.prepare(`SELECT check_json FROM socratink_checks
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)}) ORDER BY turn, seq`)
				.all(conversationId, ...ownerIds).map(parseCheck);
		},
		async linkMap(conversationId, mapConversationId, roomId, at = new Date(), mode) {
			const owner = ownerOf(conversationId);
			const home = await this.mapHome(mapConversationId, mapOwners(owner, mapConversationId));
			const result = database.prepare(`INSERT INTO socratink_map_links
				(conversation_id, map_conversation_id, owner_user_id, room_id, created_at, mode) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
				.run(conversationId, home, owner, roomId, at.toISOString(), mode ?? null);
			return result.changes === 1;
		},
		async linkMode(conversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			const row = database.prepare(`SELECT mode FROM socratink_map_links
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)})`)
				.get(conversationId, ...ownerIds) as { mode: string | null } | undefined;
			return parseMode(row?.mode);
		},
		async linkModes(conversationIds, ownerIds) {
			if (conversationIds.length === 0 || ownerIds.length === 0) return new Map();
			return modesOf(database.prepare(`SELECT conversation_id, mode FROM socratink_map_links
				WHERE conversation_id IN (${owners(conversationIds)}) AND owner_user_id IN (${owners(ownerIds)})`)
				.all(...conversationIds, ...ownerIds) as ModeRow[]);
		},
		async drawnMaps(conversationIds, ownerIds) {
			if (conversationIds.length === 0 || ownerIds.length === 0) return new Set();
			return new Set((database.prepare(`SELECT DISTINCT conversation_id FROM socratink_maps maps
				WHERE conversation_id IN (${owners(conversationIds)}) AND owner_user_id IN (${owners(ownerIds)}) AND ${notUnkept}`)
				.all(...conversationIds, ...ownerIds) as { conversation_id: string }[]).map((row) => row.conversation_id));
		},
		async linkedRoom(conversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			const row = database.prepare(`SELECT room_id FROM socratink_map_links
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)})`)
				.get(conversationId, ...ownerIds) as { room_id: string } | undefined;
			return row?.room_id;
		},
		async mapHome(conversationId, ownerIds) {
			if (ownerIds.length === 0) return conversationId;
			const row = database.prepare(`SELECT map_conversation_id FROM socratink_map_links
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)})`)
				.get(conversationId, ...ownerIds) as { map_conversation_id: string } | undefined;
			return row?.map_conversation_id ?? conversationId;
		},
		async mapChecks(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return joinChecks(await this.mapConversations(mapConversationId, ownerIds), (id) => this.checks(id, ownerIds));
		},
		async mapConversations(mapConversationId, ownerIds) {
			return [mapConversationId, ...(await this.mapLinks(mapConversationId, ownerIds)).map((link) => link.conversationId)];
		},
		async mapLinks(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return [];
			return database.prepare(`SELECT conversation_id, room_id, created_at, mode FROM socratink_map_links
				WHERE map_conversation_id = ? AND owner_user_id IN (${owners(ownerIds)}) ORDER BY created_at, conversation_id`)
				.all(mapConversationId, ...ownerIds).map((row) => parseLink(row as LinkRow));
		},
		async listMaps(ownerIds, now = Date.now()) {
			if (ownerIds.length === 0) return [];
			const homes = database.prepare(`SELECT conversation_id, MAX(created_at) AS drawn_at FROM socratink_maps
				WHERE owner_user_id IN (${owners(ownerIds)}) GROUP BY conversation_id`).all(...ownerIds) as Home[];
			return listings(this, homes, ownerIds, now);
		},
		async mapName(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			return parseName(database.prepare(`SELECT title, archived FROM socratink_map_names
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)})`).get(mapConversationId, ...ownerIds));
		},
		async saveMapName(mapConversationId, name, at = new Date()) {
			database.prepare(`INSERT INTO socratink_map_names (conversation_id, owner_user_id, title, archived, updated_at) VALUES (?, ?, ?, ?, ?)
				ON CONFLICT (conversation_id) DO UPDATE SET title = excluded.title, archived = excluded.archived, updated_at = excluded.updated_at`)
				.run(...nameRow(mapConversationId, name, at));
		},
		async mapUse(mapConversationId, ownerIds) {
			if (ownerIds.length === 0) return undefined;
			const row = database.prepare(`SELECT use_text FROM socratink_map_uses
				WHERE conversation_id = ? AND owner_user_id IN (${owners(ownerIds)})`).get(mapConversationId, ...ownerIds) as { use_text: string } | undefined;
			return row?.use_text;
		},
		async saveMapUse(mapConversationId, use, at = new Date()) {
			database.prepare(`INSERT INTO socratink_map_uses (conversation_id, owner_user_id, use_text, updated_at) VALUES (?, ?, ?, ?)
				ON CONFLICT (conversation_id) DO UPDATE SET use_text = excluded.use_text, updated_at = excluded.updated_at`)
				.run(mapConversationId, ownerOf(mapConversationId), use, at.toISOString());
		},
		async close() { database.close(); },
	};
}

/** Where the learner is on the map as a whole (Your maps, Home, the map opened from them): the room they started last
 * (`startedRoom`). On a library map with placement answers and no room started yet, it is the room "Where to begin" told
 * them to start in (`suggestedStart`), not the room of placement's last question (phone dogfood, 2026-12-17: the result
 * said "Start with Base case" and Home then said "Pick up where you left off: Call stack"). */
export function wholeMapHere(home: string, checks: readonly Check[], links: readonly RoomStart[]): string | undefined {
	const rooms = curatedAtHome(home)?.map.rooms;
	if (!rooms || links.length || !checks.length || checks.some((check) => check.kind !== 'placement')) return startedRoom(checks, links);
	const marks = rooms.slice(0, placementRooms).map((room): PlacementMark => {
		const result = checks.findLast((check) => check.roomId === room.id)?.result;
		return !result ? 'unchecked' : result === 'correct' ? 'solid' : result === 'partial' ? 'partly' : 'new';
	});
	return rooms[suggestedStart(marks, rooms.length)]!.id;
}

type Home = { conversation_id: string; drawn_at: string };

type ModeRow = { conversation_id: string; mode: string | null };
const modesOf = (rows: readonly ModeRow[]) => new Map(rows.map((row) => [row.conversation_id, parseMode(row.mode)]));

type LinkRow = { conversation_id: string; room_id: string; created_at: string; mode?: string | null };

function parseLink(row: LinkRow): MapLink {
	const mode = parseMode(row.mode);
	return { conversationId: row.conversation_id, roomId: row.room_id, at: row.created_at, ...(mode ? { mode } : {}) };
}

/** A map the app no longer offers: one from the library (gone 2026-12-31), taken from the shelf or opened by typing its topic, or
 * one left by the one-card trial (26 to 27 December 2026). Its answers stay stored, but no page shows it and no visit starts on it. */
export const retired = (mapConversationId: string, map: SkillMap): boolean =>
	curatedHomeTopic(mapConversationId) !== undefined || curatedForMap(map) !== undefined || mapConversationId.endsWith(':one-card');

async function listings(store: SkillMapStore, homes: readonly Home[], ownerIds: readonly string[], now: number): Promise<MapListing[]> {
	const rows = await Promise.all(homes.map(async (home): Promise<MapListing | undefined> => {
		const id = home.conversation_id;
		const map = await store.latestMap(id, ownerIds);
		if (!map || unkept(map) || retired(id, map)) return undefined;
		const [checks, name, links] = await Promise.all([store.mapChecks(id, ownerIds), store.mapName(id, ownerIds), store.mapLinks(id, ownerIds)]);
		const view = mapView(map, checks, wholeMapHere(id, checks, links));
		const lastActiveAt = checks.reduce((latest, check) => check.at > latest ? check.at : latest, home.drawn_at);
		const listed = listingOf(view, now);
		// Home asks the written question the room's check will open on (due-check.ts): the words only, never the key.
		const due = listed.due.map((room) => {
			const question = pageRoomOf(map, room.id)?.question;
			return question ? { ...room, question } : room;
		});
		// With no answer stored (`start`), the room may not take the question any more, so Home does not promise it.
		const asked = listed.next && !listed.start && pageRoomOf(map, listed.next.id)?.question;
		return { id, title: name?.title ?? mapTitle(view), ...listed, due,
			...(listed.next && asked && { next: { ...listed.next, question: asked } }),
			lastActiveAt, ...(name?.archived && { archived: true as const }) };
	}));
	return rows.filter((row) => row !== undefined)
		.sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt) || a.id.localeCompare(b.id)).slice(0, mapListLimit);
}

async function joinChecks(conversations: readonly string[], read: (id: string) => Promise<Check[]>): Promise<Check[]> {
	const runs = await Promise.all(conversations.map(read));
	// A door lives on the home ledger, but starts a new session after any linked practice.
	// If an older conversation resumes after a door, keep its remaining turns after the door,
	// with their original gaps. No door means the usual conversation order.
	const doors = runs[0]?.filter((check) => check.submissionId.startsWith('door:')) ?? [];
	const joined = runs.flatMap((checks, index) => {
		let offset = index * linkedTurnSpan;
		return checks.map((check) => {
			if (index === 0 && check.submissionId.startsWith('door:')) return check;
			const after = doors.findLast((door) => door.at < check.at);
			if (after && check.turn + offset <= after.turn) offset = after.turn + doorTurnGap - check.turn;
			return offset === 0 ? check : { ...check, turn: offset + check.turn,
				submissionId: mapSubmissionId(conversations, index, check.submissionId) };
		});
	});
	return doors.length ? joined.sort((a, b) => a.turn - b.turn) : joined;
}

/** A submission's id on the map: as stored in the map's own conversation (index 0), and prefixed with
 * the conversation id in a linked one, so ids from different conversations never meet. */
export function mapSubmissionId(conversations: readonly string[], index: number, submissionId: string): string {
	return index === 0 ? submissionId : `${conversations[index]}/${submissionId}`;
}

/** Where the learner said they will use the map this conversation works on, read for any conversation of that map. */
export async function mapUseFor(store: SkillMapStore, conversationId: string): Promise<string | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	return store.mapUse(home, mapOwners(owner, home));
}

/** The library map at a map home: a library copy (curatedAtHome), or a library map a typed topic started in its own
 * conversation. Room engine lookups go through here, so both get the same rooms, written questions,
 * practice and later checks (swarm finding L08, prod 2026-12-19: typed-topic rooms had none of them). */
export async function libraryAt(store: SkillMapStore, home: string, owners: readonly string[]): Promise<Curated | undefined> {
	const copy = curatedAtHome(home);
	if (copy) return copy;
	const map = await store.latestMap(home, owners);
	return map && curatedForMap(map);
}

/** A check that its map keeps once is not stored when the room holds one counted from this on: a later check its own count or
 * after, a room's first any check at all (one with no count reads as -1). Undefined for a check that always stores. */
const onceFrom = (check: Check, first = false): number | undefined => check.later ?? (first ? -1 : undefined);

/** Who may read the map at `home` from a conversation of `owner`: the owner, and also the home's own owner
 * when a link leads to a map drawn under a guest alias before sign-in. Links are made only after the route
 * checked that the session owns the map (its id or an alias), so following one grants nothing new. */
export function mapOwners(owner: string, home: string): string[] {
	const homeOwner = userIdFromConversationId(home);
	return homeOwner && homeOwner !== owner ? [owner, homeOwner] : [owner];
}

/** Who may read the map at `home` for one request: the conversation's owner and the session's people (its learner and the
 * guest ids they took over, from the session), and only when one of them owns the home. A link to a home that someone else
 * owns now, as after a guest id moved to another account, reads as nothing (Astra audit of PR 630). */
export function readableOwners(owner: string, home: string, people: readonly string[]): string[] | undefined {
	const owners = [...new Set([owner, ...people])];
	const homeOwner = userIdFromConversationId(home);
	return homeOwner && owners.includes(homeOwner) ? owners : undefined;
}

function ownerOf(conversationId: string): string {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) throw new Error('A skill map needs a conversation id that names its owner.');
	return owner;
}

function nameRow(conversationId: string, name: MapName, at: Date): [string, string, string | null, number, string] {
	return [conversationId, ownerOf(conversationId), name.title ?? null, name.archived ? 1 : 0, at.toISOString()];
}

function parseName(row: unknown): MapName | undefined {
	if (!row) return undefined;
	const { title, archived } = row as { title: string | null; archived: number | boolean };
	return { ...(title !== null && { title }), archived: archived === true || Number(archived) === 1 };
}

function checkRow(conversationId: string, owner: string, check: Check): [string, string, string, string, string, number, string, string] {
	return [conversationId, check.submissionId, check.roomId, check.callId, owner, check.turn, check.at, JSON.stringify(check)];
}

function parseCheck(row: object): Check {
	return JSON.parse((row as { check_json: string }).check_json) as Check;
}
