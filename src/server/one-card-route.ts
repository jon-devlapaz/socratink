import type { Context, Hono } from 'hono';
import { curatedById } from '../learning/curated-maps.ts';
import { oneCard, withEarlierHelp, type OneCard } from '../learning/one-card.ts';
import type { Engine } from './durable/contract.ts';
import { conversationOpening } from './room-start.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** The one-card trial (card.html): each card is one conversation that practises one written question of Recursion's base
 * case. The cards hang on a map of their own, `<learner>:one-card`, archived from the start, so the learner's real Recursion
 * map, its checks and Home never see them. Every card is linked as practice, which stores no check and moves no credit
 * (visit-mode.ts), even on a first visit. The answers themselves go through the chat's own send (browser-bridge.ts).
 * Learner data: never log what this returns. */
const topic = 'recursion';
const roomId = 'base-case';
const homeOf = (person: string) => `${person}:one-card`;
/** A trial map: Your maps never lists it, and no ordinary visit starts on it (skill-map-route.ts). */
export const isCardHome = (mapConversationId: string): boolean => mapConversationId.endsWith(':one-card');

type Options = { store: SkillMapStore; engine: Pick<Engine, 'snapshot'>;
	/** The session's learner, then the guest ids they took over at sign-in. */
	sessionPeople: (c: Context) => Promise<readonly string[]>; now?: () => Date };

export function mountOneCardRoute(app: Hono, { store, engine, sessionPeople, now = () => new Date() }: Options) {
	/** Every card of this learner, oldest first, from before sign-in too. */
	async function cardsOf(people: readonly string[]): Promise<OneCard[]> {
		const links = (await Promise.all(people.map((person) => store.mapLinks(homeOf(person), people)))).flat()
			// Only the practice conversations this route made: any other visit to the map could earn a check, and is no card.
			.filter((link) => link.mode === 'practice' && people.some((person) => link.conversationId.startsWith(`${homeOf(person)}-`)))
			.sort((a, b) => a.at.localeCompare(b.at));
		const cards = await Promise.all(links.map(async ({ conversationId, at }) => {
			const snapshot = await engine.snapshot(conversationId);
			const opening = await conversationOpening(store, conversationId, { snapshot: async () => snapshot, now });
			return opening?.question ? oneCard(conversationId, at, opening.question, snapshot, roomId) : undefined;
		}));
		return withEarlierHelp(cards.filter((card) => card !== undefined));
	}

	/** `GET <chat path>/:id/one-card`: the learner's cards. */
	app.get('/:id/one-card', async (c) => {
		c.header('Cache-Control', 'no-store');
		return c.json({ cards: await cardsOf(await sessionPeople(c)) });
	});

	/** `POST <chat path>/:id/one-card`: a card to write on. The one the learner has not finished, or a new one with the next
	 * question. The new card's id is its number, so two tabs that ask at once get the same card. */
	app.post('/:id/one-card', async (c) => {
		c.header('Cache-Control', 'no-store');
		const people = await sessionPeople(c);
		const learner = people[0];
		const curated = curatedById(topic);
		if (!learner || !curated) return c.json({ error: { type: 'not_found', message: 'Cards are not available.' } }, 404);
		const cards = await cardsOf(people);
		if (cards.some((card) => card.state !== 'finished')) return c.json({ cards });
		const home = homeOf(learner);
		await store.saveMap(home, curated.map, now());
		await store.saveMapName(home, { archived: true }, now());
		await store.linkMap(`${home}-${cards.length + 1}`, home, roomId, now(), 'practice');
		return c.json({ cards: await cardsOf(people) });
	});
}
