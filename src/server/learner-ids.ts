import { userIdFromConversationId } from '../config/session.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** Every id one learner has now: the registered user and each guest id they took over at sign-in. */
export type LearnerIds = (id: string) => Promise<readonly string[]>;

type Aliases = { findAliases(durableUserId: string): Promise<string[]>; findAliasOwner(guestUserId: string): Promise<string | undefined> };

/** A guest id names its registered user once they sign in; the user's own id names every guest id they took over. */
export function learnerIdsFrom(aliases: Aliases): LearnerIds {
	return async (id) => {
		const user = await aliases.findAliasOwner(id) ?? id;
		return [user, ...await aliases.findAliases(user)];
	};
}

const reads = ['latestMap', 'checks', 'linkMode', 'linkedRoom', 'mapHome', 'mapChecks', 'mapConversations', 'mapLinks', 'mapName', 'mapUse'] as const;

/** The map store for one operation on one conversation (a send or a grade): every read is made under the ids of the
 * conversation's learner, resolved once when the operation starts, and under no others. A chat left open from guest days
 * and reopened after sign-in otherwise read the map without the signed-in visits, and could store a later check a second
 * time (Fable audit of PR 626, 2026-12-19). Ids a caller passes are replaced, not added to: a map home owned by someone
 * who is not this learner now, as after a guest id moved to another account, reads as nothing (Astra audit of PR 627).
 * Listing a learner's maps is not here: it reads the session's own ids (skill-map-route.ts). */
export async function storeForConversation(store: SkillMapStore, conversationId: string, idsOf?: LearnerIds): Promise<SkillMapStore> {
	return (await learnerOfConversation(store, conversationId, idsOf)).store;
}

/** That store and the ids it reads under, for a grade that also reads the learner's room help. */
export async function learnerOfConversation(store: SkillMapStore, conversationId: string, idsOf?: LearnerIds): Promise<{ store: SkillMapStore; learnerIds?: readonly string[] }> {
	const owner = userIdFromConversationId(conversationId);
	if (!idsOf || !owner) return { store };
	const ids = await idsOf(owner);
	// A later check, and a page room's first answer, is stored once for the learner, so the store looks for it under the same ids.
	const scoped: SkillMapStore = { ...store, recordCheck: (id, check, _ownerIds, first) => store.recordCheck(id, check, ids, first) };
	for (const name of reads) {
		const read = store[name] as (first: unknown, ownerIds: readonly string[]) => Promise<unknown>;
		(scoped as unknown as Record<string, unknown>)[name] = (first: unknown, ownerIds: readonly string[]) => read.call(store, first, ownerIds.length === 0 ? [] : ids);
	}
	return { store: scoped, learnerIds: ids };
}
