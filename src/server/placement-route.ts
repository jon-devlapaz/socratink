import type { Hono, MiddlewareHandler } from 'hono';
import { appConfig } from '../config/app.config.ts';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, curatedLibrary, placementRooms, type Curated } from '../learning/curated-maps.ts';
import { gradePlacement, placementMark } from '../learning/placement.ts';
import type { Complete } from '../learning/skill-map-grader.ts';
import type { SkillMap } from '../learning/skill-map.ts';
import type { Engine } from './durable/contract.ts';
import { logPlacement } from './logging.ts';
import { conversationOpening } from './room-start.ts';
import type { LearnerIds } from './learner-ids.ts';
import type { RoomLabStore } from './room-lab-store.ts';
import { roomHelpUntil, type HelpSources } from './room-help.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** The library and placement for curated maps (always on since 2026-12-08). Code owns placement: the
 * page asks each fixed question, and this route grades the answer and stores it as a placement check
 * on the learner's own copy of the map. The tutor is not in the loop until the learner begins a room. */

/** `GET /api/library`: the curated maps Home lists. The same for every learner, and it holds no answers. */
export function mountLibraryRoute(app: Hono) {
	app.get(appConfig.libraryPath, (c) => c.json({ library: curatedLibrary() }));
}

/** A learner waits on this, so a slow grade gives up well before the model call's own 60 s limit. */
const gradeWithinMs = 20_000;

type PlacementOptions = {
	store: SkillMapStore;
	/** The model that would answer in this conversation, for the tutor the learner picked: learner text goes nowhere else. */
	modelFor: (conversationId: string, tutor?: Tutor) => Promise<{ complete: Complete; model: string }>;
	gradeWithinMs?: number;
	snapshot?: Engine['snapshot'];
	/** The learner's own question a chat brings back (ask-again.ts). */
	askedAgain?: (conversationId: string) => Promise<string | undefined>;
	/** The room help the grades read, and every id of the learner it is kept under, so a check says when it will count as with help. */
	roomLab?: RoomLabStore;
	/** How a grade finds the help a learner had, so the opening says the same (room-help.ts). */
	chats?: Pick<HelpSources, 'readChat' | 'recentChats'>;
	learnerIds?: LearnerIds;
	now?: () => Date;
};

/** `POST <chat path>/:id/placement`, where `:id` is the learner's home conversation for a curated map
 * (curatedHomeId). It saves the map there if it is not saved yet. With a `roomId`, it also grades the
 * `answer` to that room's first fixed check (`dontKnow: true` or no answer records "I don't know") and
 * stores the placement check. The reply is the room's mark; `unchecked` means no grade came back, and
 * the learner goes on all the same. The chat router's session check has confirmed `:id` is this learner's. */
export function mountPlacementRoute(app: Hono, options: PlacementOptions) {
	const { store } = options;
	/** `GET <chat path>/:id/opening`: what a due check or a curated room shows before the learner
	 * says anything (room-start.ts). `null` for any other conversation: an answer, not an error, as most have none.
	 * A 404 put an error in the browser console on every Home load (final dogfood of the map cards, 2026-12-15). */
	app.get('/:id/opening', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const { roomLab, learnerIds } = options;
		const helpUntil = async (home: string, roomId: string) => {
			const owner = userIdFromConversationId(id)!;
			return roomHelpUntil({ store, ...options.chats, roomLab, learnerIds: await learnerIds?.(owner) ?? [owner], map: await store.latestMap(home, mapOwners(owner, home)), home, roomId,
				conversationId: id, now: options.now?.() });
		};
		return c.json({ opening: await conversationOpening(store, id, { ...options, ...(roomLab && { helpUntil }) }) ?? null });
	});
	app.post('/:id/placement', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const curated = curatedAtHome(id);
		const body = await c.req.json().catch(() => undefined) as { roomId?: unknown; answer?: unknown; dontKnow?: unknown; tutor?: unknown } | undefined;
		if (!owner || !curated || !body || typeof body !== 'object') return invalid(c, 'Name a map from the library.');
		// A conversation started from a map room, or one with another map, keeps what it has.
		const existing = await store.latestMap(id, [owner]);
		if (await store.linkedRoom(id, [owner]) || (existing && !sameTopic(existing, curated.map))) {
			return c.json({ error: { type: 'conflict', message: 'This conversation already has a map.' } }, 409);
		}
		const map = await savedMap(store, id, owner, curated);
		if (body.roomId === undefined) return c.json({ saved: true });
		const room = curated.map.rooms.slice(0, placementRooms).find((entry) => entry.id === body.roomId);
		const answer = body.dontKnow === true ? '' : typeof body.answer === 'string' ? body.answer : undefined;
		if (!room || answer === undefined) return invalid(c, 'Answer one of the placement questions.');
		if (body.tutor !== undefined && !isTutor(body.tutor)) return invalid(c, 'Unknown tutor.');
		const tooLong = learnerMessageLengthError(answer);
		if (tooLong) return invalid(c, tooLong);
		const at = (options.now?.() ?? new Date()).toISOString();
		const started = Date.now();
		let outcome: 'graded' | 'rejected' | 'threw' | 'timeout' = 'timeout';
		const graded = (async () => {
			const { complete, model } = await options.modelFor(id, body.tutor as Tutor | undefined);
			return gradePlacement(complete, { map, checks: await store.checks(id, [owner]), roomId: room.id,
				check: curated.checks.get(room.id)![0]!, answer, at, model });
		})().then((check) => { outcome = check ? 'graded' : 'rejected'; return check; },
			() => { outcome = 'threw'; return undefined; });
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, options.gradeWithinMs ?? gradeWithinMs, undefined); });
		// A failed, rejected or slow grade leaves the room not checked. It never fails the request.
		const check = await Promise.race([graded, late]).finally(() => clearTimeout(timer));
		if (check) await store.recordCheck(id, check);
		const mark = placementMark(check);
		// Prod had no trace of why a placement was not checked (prod walk, 2026-12-18). This line says how it ended.
		logPlacement(id, { map: curated.id, roomId: room.id, outcome, mark, latencyMs: Date.now() - started });
		return c.json({ mark });
	});
}

/** Logs a placement answer the app refused before the route could grade it: a sign-in, session, rate or
 * guest check, or the route's own 400 or 409. Mounted ahead of those checks (app-factory.ts). It names the
 * status and the error's fixed type word, never learner text or the conversation id. Preview check, 2026-12-18:
 * the second and third answers came back "not checked" and left no log line at all. */
export const logPlacementRefusals: MiddlewareHandler = async (c, next) => {
	await next();
	if (c.req.method !== 'POST' || !c.req.path.endsWith('/placement') || c.res.status === 200) return;
	const body = await c.res.clone().json().catch(() => undefined) as { error?: { type?: unknown } } | undefined;
	const type = typeof body?.error?.type === 'string' ? body.error.type : undefined;
	console.log(JSON.stringify({ event: 'socratink_placement', outcome: 'refused', status: c.res.status, ...(type ? { type } : {}) }));
};

/** The learner's copy of the curated map, saved on first use. A copy from an older edition of the
 * curated file is replaced by a new version, so its checks stay. */
async function savedMap(store: SkillMapStore, id: string, owner: string, curated: Curated) {
	const saved = await store.latestMap(id, [owner]);
	const same = saved && JSON.stringify({ ...saved, version: 0 }) === JSON.stringify({ ...curated.map, version: 0 });
	if (same) return saved;
	const map = { ...curated.map, version: saved ? saved.version + 1 : curated.map.version };
	await store.saveMap(id, map);
	return await store.latestMap(id, [owner]) ?? map;
}

/** An older edition of a curated map keeps its goal sentence or its goal room. */
function sameTopic(saved: SkillMap, curated: SkillMap) {
	const goalRoom = (map: SkillMap) => map.rooms.find((room) => room.goal)?.id;
	return saved.goal === curated.goal || goalRoom(saved) === goalRoom(curated);
}

function invalid(c: { json: (body: unknown, status: 400) => Response }, message: string) {
	return c.json({ error: { type: 'invalid', message } }, 400);
}
