import { openVisit, visitModeNow } from './visit-mode.ts';
import { curatedAtHome, curatedForMap } from '../learning/curated-maps.ts';
import type { Context, Hono } from 'hono';
import { appConfig } from '../config/app.config.ts';
import { conversationBelongsToUser, userIdFromConversationId } from '../config/session.ts';
import { cleanMapUse, mapUseLimit } from '../learning/map-use.ts';
import { doorOpen, labRoom } from '../learning/room-lab.ts';
import { lastAnswerOf, mapNameLimit, mapView, readyToCheck } from '../learning/skill-map-view.ts';
import { pageRoomOf, unkept } from '../learning/skill-map.ts';
import { openFixedQuestion } from '../learning/step.ts';
import type { AuthDb } from './auth-db.ts';
import { admitSignedSession } from './chat-access.ts';
import type { Engine } from './durable/contract.ts';
import { openGoalSoon, type OpenGoalSource } from './open-goal.ts';
import { roomDay } from './room-lab-route.ts';
import type { RoomLabStore } from './room-lab-store.ts';
import { roomHelpUntil, type HelpSources } from './room-help.ts';
import { mayUndo, mountKeepRoute } from './keep-route.ts';
import { openRoomConversation, roomOpening } from './room-start.ts';
import { reportFailure } from './logging.ts';
import { againId, type WaitingQuestion } from '../learning/ask-again.ts';
import type { RateLimiter } from './rate-limit.ts';
import { mapOwners, readableOwners, wholeMapHere, type SkillMapStore } from './skill-map-store.ts';

/** A map left by the one-card trial (/card.html, 26 to 27 December 2026). Its cards stay stored as practice, but Your maps never
 * lists it and no ordinary visit starts on it, since that could earn a check. */
const isCardHome = (mapConversationId: string): boolean => mapConversationId.endsWith(':one-card');

/** `GET /api/maps`: every map the signed-in learner and their guest aliases own (saved maps,
 * slice A). The owner comes from the session only, as in History. 404 while skill maps are off.
 * With `goals`, `?open=<the conversation on screen>` also names the goal left before its map (open-goal.ts). */
export function mountMapListRoute(app: Hono, options: { secret: string; rateLimiter: RateLimiter; authDb: AuthDb;
	store: SkillMapStore | undefined; goals?: OpenGoalSource;
	/** The room help the grades read, so Home can say before a check that it will count as with help. */
	roomLab?: RoomLabStore; chats?: Pick<HelpSources, 'readChat' | 'recentChats'>;
	/** The learner's kept questions that wait to come back (ask-again.ts). */
	waiting?: (ownerIds: readonly string[]) => Promise<WaitingQuestion[]> }) {
	app.get(appConfig.mapsPath, async (c) => {
		const { store } = options;
		if (!store) return c.json({ error: { type: 'not_found', message: 'API route not found.' } }, 404);
		const session = await admitSignedSession(c, options);
		if (session instanceof Response) return session;
		const aliases = await options.authDb.findAliases(session.userId);
		c.header('Cache-Control', 'no-store');
		const owners = [session.userId, ...aliases];
		const onScreen = c.req.query('open');
		const [maps, waiting, open] = await Promise.all([store.listMaps(owners),
			// Home shows without them when they can't be read; the next load asks again.
			options.waiting?.(owners).catch(() => { reportFailure('kept_questions_failed'); return []; }) ?? [],
			options.goals && onScreen && conversationBelongsToUser(onScreen, session.userId, aliases) ? openGoalSoon(options.goals, store, owners, onScreen) : undefined]);
		const listed = maps.filter((map) => !isCardHome(map.id));
		// Home's line stands for the check that has waited longest: only that one says whether it will count.
		const first = readyToCheck(listed)[0];
		const helpedUntil = first && options.roomLab && await roomHelpUntil({ store, ...options.chats, roomLab: options.roomLab, learnerIds: owners, map: await store.latestMap(first.mapId, owners), home: first.mapId, roomId: first.id });
		const due = helpedUntil && listed.find((map) => map.id === first.mapId)?.due.find((room) => room.id === first.id);
		if (due) due.helpedUntil = helpedUntil;
		return c.json({ maps: listed, ...(open && { open }), ...(waiting.length && { waiting }) });
	});
	/** `PATCH /api/maps/:id`: rename (`title`, '' for the map's own title) or archive (`archived`) one of the
	 * learner's maps. Archiving hides a map from the main list and deletes nothing. */
	app.patch(`${appConfig.mapsPath}/:id`, async (c) => {
		const { store } = options;
		if (!store) return c.json({ error: { type: 'not_found', message: 'API route not found.' } }, 404);
		const session = await admitSignedSession(c, options);
		if (session instanceof Response) return session;
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owners = [session.userId, ...await options.authDb.findAliases(session.userId)];
		const body = await c.req.json().catch(() => undefined) as { title?: unknown; archived?: unknown } | undefined;
		const title = typeof body?.title === 'string' ? body.title.replace(/\s+/gu, ' ').trim() : undefined;
		if (!body || (body.title !== undefined && title === undefined) || (body.archived !== undefined && typeof body.archived !== 'boolean')
			|| (title?.length ?? 0) > mapNameLimit) {
			return c.json({ error: { type: 'invalid', message: `Give a name up to ${mapNameLimit} characters, or archived true or false.` } }, 400);
		}
		// Only a map's own conversation of this learner or a guest alias: never a linked one, never another learner's.
		if (!conversationBelongsToUser(id, session.userId, owners.slice(1)) || !await store.latestMap(id, owners).then((map) => map && !unkept(map))) {
			return c.json({ error: { type: 'not_found', message: 'No such map.' } }, 404);
		}
		const before = await store.mapName(id, owners);
		const named = title === undefined ? before?.title : title || undefined;
		await store.saveMapName(id, { ...(named !== undefined && { title: named }),
			archived: typeof body.archived === 'boolean' ? body.archived : before?.archived ?? false });
		return c.json({ saved: true });
	});
}

/** `GET <chat path>/:id/map`: the learner's map for one conversation, or `null` before the
 * first map is drawn. `off: true` says skill map judging is off, so the page stops asking.
 * The chat router's session check has already confirmed the conversation is this learner's.
 * `aliasesOf` gives a learner's guest ids from before sign-in, so a map drawn as a guest can be practiced. */
export function mountSkillMapRoute(app: Hono, store: SkillMapStore | undefined,
	aliasesOf: (userId: string) => Promise<string[]> = async () => [],
	lab?: { store: Pick<RoomLabStore, 'list'>; learner: (c: Context) => Promise<string | undefined> },
	/** Reads a conversation's turns, so Continue can go back to a room's open conversation (`resume` below). */
	chat?: { snapshot: Engine['snapshot']; now?: () => Date },
	/** The session's learner and the guest ids they took over at sign-in (journal-route.ts): a guest-drawn home and a
	 * signed-in visit read the same answers. From the session, never the conversation id. */
	sessionPeople: (c: Context) => Promise<readonly string[]> = async () => []) {
	app.get('/:id/map', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ map: null, off: true });
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const home = owner ? await store.mapHome(id, [owner]) : id;
		// A link to a map that someone else owns now reads as nothing (readableOwners): the home must be the learner's, one of
		// their guest ids from before sign-in, or the session's.
		const owners = owner ? readableOwners(owner, home, [...await aliasesOf(owner), ...await sessionPeople(c)]) : undefined;
		const map = owners && await store.latestMap(home, owners);
		if (!owner || !owners || !map) return c.json({ map: null });
		// The learner has not kept it: the chat's own page only learns that it can offer to (keep-route.ts).
		if (unkept(map)) return c.json({ map: null, ...(home === id && { unkept: true }) });
		// The page carries the name the shelf shows: the learner's own, else the library topic (My maps dogfood, 2026-12-08),
		// and the map's own id, so the page can rename or archive it. A library map also carries its Home card's field and
		// question, so the page is the card the learner picked (map cards build, 2026-12-14).
		const [checks, name] = await Promise.all([store.mapChecks(home, owners), store.mapName(home, owners)]);
		// Opened as itself (`whole=1`: from Your maps, Home or the map switcher), the map puts the learner where its card on the
		// shelf does (final dogfood of the map cards, 2026-12-15). A conversation started at a room of a map (discovery start,
		// Practice, Home's Start the check) is in that room until the learner answers in it: the map's latest answer can be
		// from another conversation, such as the placement that came before "Start with". Drafted maps too: Start the check
		// on one marked the room of the map's latest answer (prod, 2026-12-14).
		const here = c.req.query('whole') === '1' ? wholeMapHere(home, checks, await store.mapLinks(home, owners))
			: home === id ? undefined : (await store.checks(id, [owner])).at(-1)?.roomId ?? await store.linkedRoom(id, [owner]);
		const library = curatedAtHome(home);
		const title = name?.title ?? library?.topic;
		const view = mapView(map, checks, here);
		const lastAnswer = lastAnswerOf(checks, id, home);
		// A chat stored before 2026-12-29 can hold a curated map that typed words opened. The signed-in learner owns the door tries,
		// even when the map belongs to a guest alias. Only the state goes on the map.
		const source = library ?? curatedForMap(map);
		const learner = source && await lab?.learner(c);
		if (source && learner && lab) {
			const records = await lab.store.list(learner, source.id);
			const today = roomDay(c);
			view.library = source.id;
			for (const room of view.rooms) {
				if (!labRoom(source.id, room.id)) continue;
				const record = records.get(room.id);
				const last = record?.tries.at(-1);
				room.door = last?.passed ? (record?.home && record.home !== home ? 'elsewhere' : 'through')
					: record?.door ? 'trying' : !last ? 'untried'
					: doorOpen([last], today) ? 'again' : 'missed';
			}
		}
		return c.json({ map: { ...view, id: home, ...(title && { title }), ...(library && { course: library.course, field: library.field, hook: library.hook }),
			...(home === id && map.kept && mayUndo(checks) && { kept: map.kept }) }, ...(lastAnswer && { lastAnswer }) });
	});
	if (store && chat) mountKeepRoute(app, store, chat);
	// Practice this room: start the new conversation `:id` on the map of conversation `from`, at a room.
	// `use`, optional, is where the learner said they will use the map: kept on the map for every room's tutor.
	// `resume: true` (Home's Continue, Practice) asks for the room's open conversation first: the reply names it
	// (`resume`) and `:id` stays unused. A check from memory never asks, so it always starts a new conversation.
	// `opening` says the room shows a written opening (room-start.ts), so the page writes nothing in the answer box.
	app.post('/:id/map/link', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ error: { type: 'off', message: 'Skill maps are off.' } }, 404);
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { from?: unknown; roomId?: unknown; use?: unknown; resume?: unknown } | undefined;
		const from = typeof body?.from === 'string' ? body.from : undefined;
		const roomId = typeof body?.roomId === 'string' ? body.roomId : undefined;
		const use = cleanMapUse(body?.use);
		if (body?.use !== undefined && !use && (typeof body.use !== 'string' || body.use.trim())) {
			return c.json({ error: { type: 'invalid', message: `Say where you will use it in up to ${mapUseLimit} characters.` } }, 400);
		}
		// The chat of a question that came back is practice, in no room (ask-again.ts).
		// The session check covered `:id`; the map's conversation must be the same learner's, or a guest alias's.
		if (!owner || !from || !roomId || from === id || againId(id) || !conversationBelongsToUser(from, owner, await aliasesOf(owner))) {
			return c.json({ error: { type: 'invalid', message: 'Name a room on one of your maps.' } }, 400);
		}
		const home = await store.mapHome(from, mapOwners(owner, from));
		// The map a link leads to must be this learner's too: a link to a map someone else owns now grants nothing (Astra, PR 630).
		const map = !isCardHome(home) && conversationBelongsToUser(home, owner, await aliasesOf(owner)) ? await store.latestMap(home, mapOwners(owner, home)) : undefined;
		if (!map?.rooms.some((room) => room.id === roomId) || unkept(map)) {
			return c.json({ error: { type: 'invalid', message: 'Name a room on one of your maps.' } }, 400);
		}
		// A page room's question is asked in the map's own chat, which has no link. While it still waits there, that chat is the
		// room, even when an empty visit was opened since. `home` is this learner's, guest ids included (checked above).
		const page = pageRoomOf(map, roomId);
		if (body?.resume === true && chat && page && home !== id && await visitModeNow(store, owner, home, roomId, chat.now?.()) === 'study'
			&& openFixedQuestion(await chat.snapshot(home))?.question === page.question) return c.json({ resume: home, opening: true });
		const open = body?.resume === true && chat ? await openRoomConversation(store, chat.snapshot, owner, home, roomId, chat.now) : undefined;
		// Go back only to a visit of the kind a new one would be. A first sitting left open stores its answers, so
		// "Practice now" before the room's check starts a practice visit of its own (practice never moves the check).
		// A visit stored before modes existed stored its answers too.
		const sameKind = open && open !== id && (await store.linkMode(open, [owner]) ?? 'study') === await visitModeNow(store, owner, home, roomId, chat?.now?.());
		if (open && sameKind) return c.json({ resume: open, opening: true });
		// A conversation that has a map or a link of its own keeps it. The same link again is a success: a slow request
		// can reach the server twice, and the second answer is the one the learner sees (Home desk on prod, 2026-12-14).
		if (await store.latestMap(id, [owner])) return c.json({ error: { type: 'conflict', message: 'This conversation already has a map.' } }, 409);
		if (!(await openVisit(store, id, home, roomId)).linked) {
			const same = await store.mapHome(id, [owner]) === home && await store.linkedRoom(id, [owner]) === roomId;
			if (!same) return c.json({ error: { type: 'conflict', message: 'This conversation already has a map.' } }, 409);
		}
		if (use) await store.saveMapUse(home, use);
		return c.json({ linked: true, opening: await roomOpening(store, id) !== undefined });
	});
}
