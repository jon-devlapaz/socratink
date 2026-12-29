import { userIdFromConversationId } from '../src/config/session.ts';
import * as judge from '../src/server/skill-map-judge.ts';
import { roomHelp } from '../src/server/room-help.ts';

// Tests that judge a snapshot with no engine behind it. The app saves every chat, and a grade reads the learner's other chats
// (room-help.ts), so each snapshot judged here is saved too. A message was sent when it was first judged, unless its test says.
const saved = new WeakMap();

/** The chats saved beside a map store, as the app hands them to a grade. */
export function savedChats(store) {
	if (!saved.has(store)) saved.set(store, new Map());
	const chats = saved.get(store);
	return { readChat: async (id) => chats.get(id) ?? { submissions: [], messages: [] },
		recentChats: async (owners) => [...chats.keys()].filter((id) => owners.includes(userIdFromConversationId(id))) };
}

/** Saves a chat as its learner sees it at `now`, with no grade. Messages before `submissionId` with no time of their own were sent long before. */
export function saveChat({ store, conversationId, snapshot, submissionId, now = new Date() }) {
	savedChats(store);
	const chats = saved.get(store);
	const before = new Map(chats.get(conversationId)?.submissions.map((entry) => [entry.id, entry.at]));
	const chat = { ...snapshot, submissions: snapshot.submissions.map((entry) => ({ ...entry, at: entry.at ?? before.get(entry.id) ?? (entry.id === submissionId ? now.getTime() : 0) })) };
	chats.set(conversationId, chat);
	return chat;
}

export const judgeSubmission = (options) => judge.judgeSubmission({ ...options, ...savedChats(options.store), snapshot: saveChat(options) });

/** Each message whose reply was help for a room, oldest first: `by` is its chat and id, `at` when it was sent. */
export async function helpFor({ store, roomLab, learnerIds, readChat = savedChats(store).readChat, chats }, home, roomId) {
	const owners = learnerIds ?? [userIdFromConversationId(home)];
	const ids = chats ?? await savedChats(store).recentChats(owners);
	const found = [];
	for (const chat of new Set([home, ...ids])) for (const { id, at } of (await readChat(chat)).submissions) {
		const [time] = await roomHelp({ store, conversationId: `${owners[0]}:reader`, roomLab, learnerIds, readChat, recentChats: async () => ids }, { map: await store.latestMap(home, owners), home, roomId }, new Date(at), (other, message) => other !== chat || message !== id);
		if (time) found.push({ by: `${chat}/${id}`, at: time.toISOString() });
	}
	return found.sort((a, b) => a.at.localeCompare(b.at));
}
