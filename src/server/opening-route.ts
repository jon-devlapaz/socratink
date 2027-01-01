import type { Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import type { Engine, EngineOptions } from './durable/contract.ts';
import { conversationOpening } from './room-start.ts';
import type { LearnerIds } from './learner-ids.ts';
import type { RoomLabStore } from './room-lab-store.ts';
import { roomHelpUntil, type HelpSources } from './room-help.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

type OpeningOptions = {
	store: SkillMapStore;
	snapshot?: Engine['snapshot'];
	/** The learner's own question a chat brings back (ask-again.ts). */
	askedAgain?: EngineOptions['askedAgain'];
	/** The room help the grades read, and every id of the learner it is kept under, so a check says when it will count as with help. */
	roomLab?: RoomLabStore;
	/** How a grade finds the help a learner had, so the opening says the same (room-help.ts). */
	chats?: Pick<HelpSources, 'readChat' | 'recentChats'>;
	learnerIds?: LearnerIds;
	now?: () => Date;
};

export function mountOpeningRoute(app: Hono, options: OpeningOptions) {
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
}
