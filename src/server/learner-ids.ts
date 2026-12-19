import type { SkillMapStore } from './skill-map-store.ts';

/** Every id one learner has: the registered user and each guest id they took over at sign-in. */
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

/** Reads a learner's map rows under all of their ids, whichever one a conversation id carries (Fable audit of PR 626,
 * 2026-12-19). A chat left open from guest days and reopened after sign-in otherwise read the map without the signed-in
 * visits: it could store a later check a second time and grade against a partial record. Rows are only ever written
 * under a conversation's own owner, and every id added here is the same person's, so no one else's rows are reached. */
export function withLearnerIds(store: SkillMapStore, idsOf: LearnerIds): SkillMapStore {
	const widen = async (ownerIds: readonly string[]) => [...new Set([...ownerIds, ...(await Promise.all(ownerIds.map(idsOf))).flat()])];
	const wrapped: SkillMapStore = { ...store };
	for (const name of reads) {
		const read = store[name] as (id: string, ownerIds: readonly string[]) => Promise<unknown>;
		(wrapped as unknown as Record<string, unknown>)[name] = async (id: string, ownerIds: readonly string[]) => read.call(store, id, await widen(ownerIds));
	}
	wrapped.listMaps = async (ownerIds, now) => store.listMaps(await widen(ownerIds), now);
	return wrapped;
}
