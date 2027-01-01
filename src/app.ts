import { waitUntil } from '@vercel/functions';
import { Hono, type Context } from 'hono';
import { createApp, recentChats } from './app-factory.ts';
import { getAuthDb } from './server/auth-runtime.ts';
import { resolveSessionSecret } from './config/session.ts';
import { readSession } from './server/session.ts';
import { resolveDatabaseTarget } from './config/database.ts';
import { appInference } from './inference/index.ts';
import { askedAgain, mountAskAgainRoute, waitingQuestions } from './server/ask-again.ts';
import { mountBrowserBridge } from './server/durable/browser-bridge.ts';
import { mountGoalsRoute } from './server/goals-route.ts';
import { createRoomLabStore } from './server/room-lab-store.ts';
import { mountJournalRoute } from './server/journal-route.ts';
import { createRevisionStore } from './server/revision-store.ts';
import { openEngine } from './server/durable/engine.ts';
import { logJudged, logTurn, reportFailure } from './server/logging.ts';
import { mountOpeningRoute } from './server/opening-route.ts';
import { completeWith } from './server/skill-map-judge.ts';
import { mountSkillMapRoute } from './server/skill-map-route.ts';
import { createSkillMapStore } from './server/skill-map-store.ts';
import { getTraceStore } from './server/trace-store.ts';
import { learnerIdsFrom } from './server/learner-ids.ts';

const target = resolveDatabaseTarget(process.env);
const inference = appInference(process.env);
// Skill maps are always on (Jon, 2026-12-08). Each judged turn costs extra model calls (#290 slice 2).
// No library since 2026-12-31 (Jon): a learner brings a page or types a goal. Rooms begun from it before stay readable.
const skillMap = createSkillMapStore(target);
// Each send and grade reads the map under every id of the conversation's learner now (a guest id and the user who took it over).
const learnerIds = learnerIdsFrom({ findAliases: (user) => getAuthDb().findAliases(user), findAliasOwner: (guest) => getAuthDb().findAliasOwner(guest) });
// Every model call and judging outcome goes to socratink_events (trace-store.ts), so each learner's session can be read back whole.
const trace = getTraceStore();
const roomLab = createRoomLabStore(target);
// A learner's revisions of their answers: kept beside the originals, read by the journal only, never graded (revision-store.ts).
const revisions = createRevisionStore(target);
const standIn = process.env.VERCEL_ENV !== 'production';
// One-room maps from a goal on the learner's own page (page-room.ts), and Home's way back to a goal left before its map.
// One switch for both, so neither is on without the other. On since 2026-12-26 (Jon: "Yes, switch it on"); set it to
// false to turn both off again.
const pageRooms: boolean = true;
// The room help the grades read. The map list and a check's opening read the same, so they never say what a grade will not do.
const roomHelp = standIn ? undefined : roomLab;
const engine = await openEngine({ target, roomLab: roomHelp, recentChats, askedAgain: (id) => askedAgain(roomLab, id, learnerIds), resolveModel: inference.resolveModel, keepAlive: waitUntil, report: reportFailure, logTurn, skillMap, learnerIds, logJudged, curatedMaps: true, pageRooms, trace,
	// The short tutor in rooms from a learner's page (short-tutor.ts). Unset the setting and the next message goes to the other tutor.
	roomTutor: Boolean(process.env.SOCRATINK_ROOM_TUTOR_MODEL?.trim()),
	// It writes the opening too, on a preview only, until Jon has tried it (experiments/2026-12-30-one-tutor-opening.md).
	shortOpening: process.env.VERCEL_ENV === 'preview',
	// A goal typed with no page gets the same loop, also on a preview only until its test passes (experiments/2027-01-01-goal-without-a-page.md).
	writtenKeys: process.env.VERCEL_ENV === 'preview' });
const chats = { readChat: engine.readChat, recentChats };
const chat = new Hono();

/** The signed-in learner and the guest ids they took over at sign-in, from the session (never from a conversation id). */
async function sessionPeople(context: Context): Promise<string[]> {
	const session = await readSession(context, resolveSessionSecret(process.env), getAuthDb());
	return session ? [session.userId, ...await getAuthDb().findAliases(session.userId)] : [];
}
mountSkillMapRoute(chat, skillMap, (userId) => getAuthDb().findAliases(userId), engine, sessionPeople);
// A learner's own question, kept to come back in three days (ask-again.ts).
mountAskAgainRoute(chat, { store: roomLab, snapshot: engine.snapshot });
mountJournalRoute(chat, skillMap, engine, Date.now, sessionPeople, revisions);
mountOpeningRoute(chat, { store: skillMap, snapshot: engine.snapshot, askedAgain: (id) => askedAgain(roomLab, id, learnerIds), roomLab: roomHelp, chats, learnerIds });
// Goals from a page the learner adds on Home come from the model their tutor uses. No trace: the page is not kept until they send it.
mountGoalsRoute(chat, { modelFor: async (id, tutor, signal) => ({ complete: completeWith(await inference.resolveModel(id, await inference.selection(tutor)), undefined, signal) }) });
mountBrowserBridge(chat, engine, inference.selection);

/** On a preview a kept question is back at once, so both halves can be tried in one sitting (Jon tries PR 754 there first). */
const waiting = async (owners: readonly string[]) => (await waitingQuestions({ store: roomLab, peek: engine.peek }, owners))
	.map((kept) => process.env.VERCEL_ENV === 'preview' ? { ...kept, back: kept.at.slice(0, 4) } : kept);

export default createApp(chat, inference, skillMap, pageRooms ? engine.peek : undefined, roomHelp, engine.readChat, waiting);
