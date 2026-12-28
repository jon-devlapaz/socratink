import type { Context, Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { answerCards, answerRooms } from '../learning/answer-card.ts';
import { curatedAtHome } from '../learning/curated-maps.ts';
import { journalView } from '../learning/journal-view.ts';
import { mapView } from '../learning/skill-map-view.ts';
import { learnerWordsFromHistory } from '../ui/chat-turns.ts';
import { project } from './durable/browser-projection.ts';
import type { Engine } from './durable/contract.ts';
import type { Check, SkillMap } from '../learning/skill-map.ts';
import { sameRevision, type RevisionStore } from './revision-store.ts';
import { mapSubmissionId, readableOwners, type MapLink, type SkillMapStore } from './skill-map-store.ts';

/** `GET <chat path>/:id/journal`: the learner's journal (#395 stage 1) for the map conversation `:id`
 * works on, or `null` before a map is drawn. Read-only: the words come from the conversation log of the
 * map's own conversation and its linked practice conversations, the notes from stored checks, and no
 * model is called. The chat router's session check has already confirmed `:id` is this learner's, and a
 * link is only ever made to a map the learner owns, so following one grants nothing new. Learner data:
 * never log what this returns. */
type Scope = { home: string; owner: string; owners: string[]; map: SkillMap; checks: Check[]; links: MapLink[]; conversations: string[] };

/** The map `id` works on, read as this learner: their home or a home of one of their guest ids, and only their own visits. */
async function scopeOf(store: SkillMapStore, id: string, people: readonly string[]): Promise<Scope | undefined> {
	const owner = userIdFromConversationId(id);
	if (!owner) return undefined;
	const home = await store.mapHome(id, [owner]);
	const owners = readableOwners(owner, home, people);
	const map = owners && await store.latestMap(home, owners);
	if (!owners || !map) return undefined;
	const [checks, allLinks] = await Promise.all([store.mapChecks(home, owners), store.mapLinks(home, owners)]);
	// Only this learner's visits: a conversation of anyone else is never read, whatever a link row says.
	const links = allLinks.filter((link) => owners.includes(userIdFromConversationId(link.conversationId) ?? ''));
	return { home, owner, owners, map, checks, links, conversations: [home, ...links.map((link) => link.conversationId)] };
}

/** The answer cards of one conversation of the map, by its own submission ids, with each turn's room. */
async function cardsOf(engine: Pick<Engine, 'snapshot'>, scope: Scope, index: number) {
	const conversation = scope.conversations[index]!;
	const snapshot = await engine.snapshot(conversation);
	const link = index > 0 ? scope.links[index - 1]! : undefined;
	// Each turn's room, from the stored steps: a due room's words wait wherever they were written (a typed topic's own chat too).
	const rooms = answerRooms(snapshot, link?.roomId);
	return { snapshot, rooms, cards: answerCards(snapshot, rooms, link?.mode === 'practice') };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const revisionLimit = 4000;
const revisionsPerAnswer = 20;

export function mountJournalRoute(app: Hono, store: SkillMapStore | undefined, engine: Pick<Engine, 'snapshot'>,
	now: () => number = Date.now,
	/** The session's learner and the guest ids they took over at sign-in. Read from the session, never from the
	 * conversation id, so a guest-drawn home and a signed-in visit show one journal and a stale guest cookie gains nothing. */
	sessionPeople: (c: Context) => Promise<readonly string[]> = async () => [],
	/** The learner's revisions of their answers (revision-store.ts). */
	revisions?: RevisionStore) {
	app.get('/:id/journal', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ journal: null, off: true });
		const scope = await scopeOf(store, c.req.param('id'), await sessionPeople(c));
		if (!scope) return c.json({ journal: null });
		const { home, owners, map, checks, conversations } = scope;
		const [name, kept] = await Promise.all([store.mapName(home, owners), revisions?.list(conversations, owners) ?? []]);
		// The name the shelf and the map page show: the learner's own, else the library topic, else the map's goal.
		const title = name?.title ?? curatedAtHome(home)?.topic;
		// Revisions by answer, read once. Only revisions these learner ids wrote: never another account's (Astra, PR 631).
		const versions = Map.groupBy(kept, (each) => `${each.conversationId}\n${each.submissionId}`);
		// An answer whose reply failed can have its mark (a written later check is marked before the reply). When the learner sent the
		// same words again, the journal shows them once, so the mark goes to the entry it shows.
		const marked = new Set(checks.map((check) => check.submissionId));
		const shownAs = new Map<string, string>();
		const words = (await Promise.all(conversations.map(async (conversation, index) => {
			const { snapshot, rooms, cards } = await cardsOf(engine, scope, index);
			return learnerWordsFromHistory(project(conversation, snapshot))
				.map(({ resent = [], ...each }) => {
					const counted = resent.find((sent) => marked.has(mapSubmissionId(conversations, index, sent)));
					if (counted) shownAs.set(mapSubmissionId(conversations, index, counted), mapSubmissionId(conversations, index, each.submissionId));
					const found = cards.get(each.submissionId);
					// Help that came after the answer that counts is no help on it.
					const card = found && counted ? { ...found, helpShown: cards.get(counted)?.helpShown } : found;
					const revised = (versions.get(`${conversation}\n${each.submissionId}`) ?? []).map(({ id, words, at }) => ({ id, words, at }));
					return { ...each, submissionId: mapSubmissionId(conversations, index, each.submissionId),
						...(rooms.has(each.submissionId) ? { roomId: rooms.get(each.submissionId) } : {}),
						// `source` names the original a revision goes to: this conversation and its own submission id.
						...(card ? { card: { ...card, source: { conversationId: conversation, submissionId: each.submissionId },
							...(revised.length ? { revisions: revised } : {}) } } : {}) };
				});
		}))).flat();
		return c.json({ journal: journalView({ ...mapView(map, checks), ...(title && { title }) },
			checks.map((check) => ({ ...check, submissionId: shownAs.get(check.submissionId) ?? check.submissionId })), words, now()) });
	});

	/** `POST <chat path>/:id/journal/revisions` `{ id, submissionId, words }`: keep the learner's revision of one of their
	 * answers in conversation `:id`, beside the original (Alpha 1, Jon's approval 2026-12-20). Only a finished answer that the
	 * journal shows with a card can be revised, only on a map this learner owns, and not while its room's check is due, so
	 * earlier work cannot come back before the fresh attempt. The revision is kept under the signed-in writer, with the words
	 * exactly as sent. Nothing else changes: no tutor turn, grade, check, level or schedule. `id` is made by the page: sent
	 * again after a lost receipt, it answers 200 with nothing new and no words back, even once the room is due; under other
	 * words, 409. At most `revisionsPerAnswer` versions per answer, so the journal's read stays bounded. */
	app.post('/:id/journal/revisions', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store || !revisions) return c.json({ error: { type: 'off', message: 'Revisions are off.' } }, 404);
		const body = await c.req.json().catch(() => undefined) as { id?: unknown; submissionId?: unknown; words?: unknown } | undefined;
		const words = typeof body?.words === 'string' ? body.words : '';
		if (typeof body?.id !== 'string' || !uuid.test(body.id) || typeof body.submissionId !== 'string' || !keepable(words)) {
			return c.json({ error: { type: 'invalid', message: `Write your revision in up to ${revisionLimit} characters.` } }, 400);
		}
		const id = c.req.param('id');
		const people = await sessionPeople(c);
		const scope = await scopeOf(store, id, people);
		const index = scope ? scope.conversations.indexOf(id) : -1;
		const card = scope && index >= 0 ? await finishedCard(engine, scope, index, body.submissionId) : undefined;
		if (!scope || !card) return c.json({ error: { type: 'not_found', message: 'There is no answer of yours to revise here.' } }, 404);
		// The session's learner wrote it. A chat with no session behind it (tests) has only its owner.
		const wanted = { id: body.id, writer: people[0] ?? scope.owner, conversationId: id, submissionId: body.submissionId, words };
		// A receipt lost and the same revision sent again, perhaps after signing in: settled by its id, before anything else,
		// when one of this learner's ids wrote it. The stored writer stays as it was.
		const earlier = await revisions.get(body.id);
		if (earlier) return scope.owners.includes(earlier.writer) && sameRevision(earlier, { ...wanted, writer: earlier.writer })
			? c.json({ revision: { id: body.id } }, 200) : c.json({ error: { type: 'conflict', message: 'That revision is already kept with other words.' } }, 409);
		const nextCheck = mapView(scope.map, scope.checks).rooms.find((room) => room.id === card.room.id)?.nextCheckAt;
		if (nextCheck !== undefined && Date.parse(nextCheck) <= now()) {
			return c.json({ error: { type: 'due', message: 'Try this room from memory first. You can revise after.' } }, 409);
		}
		const at = new Date(now());
		const kept = await revisions.append({ ...wanted, at }, revisionsPerAnswer);
		if (kept === 'full') return c.json({ error: { type: 'limit', message: `This answer already has ${revisionsPerAnswer} revisions.` } }, 409);
		if (kept === 'conflict') return c.json({ error: { type: 'conflict', message: 'That revision is already kept with other words.' } }, 409);
		return c.json({ revision: { id: body.id, ...(kept === 'added' ? { at: at.toISOString() } : {}) } }, kept === 'added' ? 201 : 200);
	});
}

/** Words a revision can keep exactly: not blank, at most `revisionLimit` UTF-16 units, and nothing a store would change
 * (a NUL, which SQLite cuts at, or half of a surrogate pair). */
function keepable(words: string): boolean {
	return words.trim() !== '' && words.length <= revisionLimit && !words.includes('\u0000') && (words as { isWellFormed(): boolean }).isWellFormed();
}

/** The card of a finished answer the journal shows, or none: a failed, stopped or waiting turn, or one a retry superseded,
 * is no original to revise (Astra, PR 631: a revision of a failed answer vanished once its retry succeeded). */
async function finishedCard(engine: Pick<Engine, 'snapshot'>, scope: Scope, index: number, submissionId: string) {
	const { snapshot, cards } = await cardsOf(engine, scope, index);
	const finished = snapshot.submissions.find((each) => each.id === submissionId)?.outcome === 'completed';
	const shown = learnerWordsFromHistory(project(scope.conversations[index]!, snapshot)).some((each) => each.submissionId === submissionId);
	return finished && shown ? cards.get(submissionId) : undefined;
}
