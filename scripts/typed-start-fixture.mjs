import { curatedById } from '../src/learning/curated-maps.ts';

/** A chat stored before 2026-12-29, when typed words opened a library map: its map, and the step on its first message. The
 * app starts no chat this way any more (typed-topic.test.mjs). It still reads the ones it stored. */
export async function storedTypedStart(store, conversationId, at = new Date()) {
	const { topic, map, checks } = curatedById('recursion');
	const [first] = map.rooms;
	const [{ prompt, keyIdeas }] = checks.get(first.id);
	await store.saveMap(conversationId, map, at);
	return { kind: 'curated-start', topic, rooms: map.rooms.map((room) => room.title), roomTitle: first.title, question: prompt, roomId: first.id, keyIdeas };
}
