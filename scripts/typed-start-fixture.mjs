import { DatabaseSync } from 'node:sqlite';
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

/** Puts that step on a closed engine's first message, as the engine kept it then. */
export function keepStartStep(filename, step) {
	const database = new DatabaseSync(filename);
	try {
		for (const { namespace, seq, writes } of database.prepare('SELECT namespace, seq, writes FROM pi_commits ORDER BY seq').all()) {
			const kept = JSON.parse(writes);
			const entry = kept.find(({ type, value }) => type === 'entry' && value.kind === 'socratink.input');
			if (!entry) continue;
			entry.value.data = { requestId: entry.value.data.requestId, step };
			database.prepare('UPDATE pi_commits SET writes = ? WHERE namespace = ? AND seq = ?').run(JSON.stringify(kept), namespace, seq);
			return;
		}
		throw new Error('no message to put the step on');
	} finally { database.close(); }
}
