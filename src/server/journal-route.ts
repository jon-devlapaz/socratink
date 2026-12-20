import type { Context, Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { answerCards, answerRooms } from '../learning/answer-card.ts';
import { curatedAtHome } from '../learning/curated-maps.ts';
import { journalView } from '../learning/journal-view.ts';
import { mapView } from '../learning/skill-map-view.ts';
import { learnerWordsFromHistory } from '../ui/chat-turns.ts';
import { project } from './durable/browser-projection.ts';
import type { Engine } from './durable/contract.ts';
import { mapSubmissionId, readableOwners, type SkillMapStore } from './skill-map-store.ts';

/** `GET <chat path>/:id/journal`: the learner's journal (#395 stage 1) for the map conversation `:id`
 * works on, or `null` before a map is drawn. Read-only: the words come from the conversation log of the
 * map's own conversation and its linked practice conversations, the notes from stored checks, and no
 * model is called. The chat router's session check has already confirmed `:id` is this learner's, and a
 * link is only ever made to a map the learner owns, so following one grants nothing new. Learner data:
 * never log what this returns. */
export function mountJournalRoute(app: Hono, store: SkillMapStore | undefined, engine: Pick<Engine, 'snapshot'>,
	now: () => number = Date.now,
	/** The session's learner and the guest ids they took over at sign-in. Read from the session, never from the
	 * conversation id, so a guest-drawn home and a signed-in visit show one journal and a stale guest cookie gains nothing. */
	sessionPeople: (c: Context) => Promise<readonly string[]> = async () => []) {
	app.get('/:id/journal', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ journal: null, off: true });
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		if (!owner) return c.json({ journal: null });
		const home = await store.mapHome(id, [owner]);
		const owners = readableOwners(owner, home, await sessionPeople(c));
		const map = owners && await store.latestMap(home, owners);
		if (!owners || !map) return c.json({ journal: null });
		const [checks, allLinks, name] = await Promise.all([store.mapChecks(home, owners), store.mapLinks(home, owners),
			store.mapName(home, owners)]);
		// Only this learner's visits: a conversation of anyone else is never read, whatever a link row says.
		const links = allLinks.filter((link) => owners.includes(userIdFromConversationId(link.conversationId) ?? ''));
		const conversations = [home, ...links.map((link) => link.conversationId)];
		// The name the shelf and the map page show: the learner's own, else the library topic, else the map's goal.
		const title = name?.title ?? curatedAtHome(home)?.topic;
		const words = (await Promise.all(conversations.map(async (conversation, index) => {
			const snapshot = await engine.snapshot(conversation);
			const link = index > 0 ? links[index - 1]! : undefined;
			// Each turn's room, from the stored steps: a due room's words wait wherever they were written (a typed topic's own chat too).
			const rooms = answerRooms(snapshot, link?.roomId);
			const cards = answerCards(snapshot, rooms, link?.mode === 'practice');
			return learnerWordsFromHistory(project(conversation, snapshot))
				.map((each) => ({ ...each, submissionId: mapSubmissionId(conversations, index, each.submissionId),
					...(rooms.has(each.submissionId) ? { roomId: rooms.get(each.submissionId) } : {}),
					...(cards.has(each.submissionId) ? { card: cards.get(each.submissionId) } : {}) }));
		}))).flat();
		return c.json({ journal: journalView({ ...mapView(map, checks), ...(title && { title }) }, checks, words, now()) });
	});
}
