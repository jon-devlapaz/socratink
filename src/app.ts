import { waitUntil } from '@vercel/functions';
import { Hono, type Context } from 'hono';
import { createApp } from './app-factory.ts';
import { getAuthDb } from './server/auth-runtime.ts';
import { resolveSessionSecret } from './config/session.ts';
import { readSession } from './server/session.ts';
import { resolveDatabaseTarget } from './config/database.ts';
import { appInference } from './inference/index.ts';
import { mountBrowserBridge } from './server/durable/browser-bridge.ts';
import { mountGauntletRoute } from './server/gauntlet-route.ts';
import { mountGoalsRoute } from './server/goals-route.ts';
import { mountTutorTry } from './server/tutor-try.ts';
import { mountRoomLabRoute } from './server/room-lab-route.ts';
import { createRoomLabStore } from './server/room-lab-store.ts';
import { mountJournalRoute } from './server/journal-route.ts';
import { createRevisionStore } from './server/revision-store.ts';
import { openEngine } from './server/durable/engine.ts';
import { logJudged, logTurn, reportFailure } from './server/logging.ts';
import { mountLibraryRoute, mountPlacementRoute } from './server/placement-route.ts';
import { completeWith, converseWith } from './server/skill-map-judge.ts';
import { mountSkillMapRoute } from './server/skill-map-route.ts';
import { createSkillMapStore } from './server/skill-map-store.ts';
import { getTraceStore } from './server/trace-store.ts';
import { learnerIdsFrom } from './server/learner-ids.ts';

const target = resolveDatabaseTarget(process.env);
const inference = appInference(process.env);
// Skill maps and the course map library are always on (Jon, 2026-12-08: no more switches for them). Each judged turn
// costs extra model calls (#290 slice 2). Home lists the curated maps and code asks their placement questions
// (placement-route.ts); a typed first message that names one starts on its map.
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
const engine = await openEngine({ target, roomLab: roomHelp, resolveModel: inference.resolveModel, keepAlive: waitUntil, report: reportFailure, logTurn, skillMap, learnerIds, logJudged, curatedMaps: true, pageRooms, trace });
const chat = new Hono();

async function registeredLearner(context: Context) {
	const session = await readSession(context, resolveSessionSecret(process.env), getAuthDb());
	return session?.kind === 'registered' ? session.userId : undefined;
}
/** The signed-in learner and the guest ids they took over at sign-in, from the session (never from a conversation id). */
async function sessionPeople(context: Context): Promise<string[]> {
	const session = await readSession(context, resolveSessionSecret(process.env), getAuthDb());
	return session ? [session.userId, ...await getAuthDb().findAliases(session.userId)] : [];
}
mountSkillMapRoute(chat, skillMap, (userId) => getAuthDb().findAliases(userId), { store: roomLab, learner: registeredLearner }, engine, sessionPeople);
mountJournalRoute(chat, skillMap, engine, Date.now, sessionPeople, revisions);
mountPlacementRoute(chat, { store: skillMap, snapshot: engine.snapshot, roomLab: roomHelp, learnerIds, modelFor: async (id, tutor) => {
	const config = await inference.resolveModel(id, await inference.selection(tutor), 'grader');
	return { complete: completeWith(config, { store: trace, conversationId: id, operation: 'placement' }), model: config.modelId };
} });
// The voice gauntlet grades with the model this learner's tutor uses, and stores nothing (gauntlet-route.ts).
mountGauntletRoute(chat, { modelFor: async (id, tutor) => ({ complete: completeWith(await inference.resolveModel(id, await inference.selection(tutor)),
	{ store: trace, conversationId: id, operation: 'gauntlet' }) }) });
// Goals from a page the learner adds on Home come from the model their tutor uses. No trace: the page is not kept until they send it.
mountGoalsRoute(chat, { modelFor: async (id, tutor, signal) => ({ complete: completeWith(await inference.resolveModel(id, await inference.selection(tutor)), undefined, signal) }) });
// The room lab (door test + teach agent, room-lab-route.ts) uses the learner's tutor model. Its tries live in
// socratink_room_lab (room-lab-store.ts). Stand-in days, "start over" and guests are for previews, never production.
mountRoomLabRoute(chat, { store: roomLab, maps: skillMap, standIn, aliasesOf: (owner) => getAuthDb().findAliases(owner),
	registered: async (context) => Boolean(await registeredLearner(context)), modelFor: async (id, tutor) => {
	const config = await inference.resolveModel(id, await inference.selection(tutor));
	const scope = { store: trace, conversationId: id, operation: 'room_lab' } as const;
	return { complete: completeWith(config, scope), converse: converseWith(config, scope), model: config.modelId };
} });
// Jon's blind try of the short tutor: this branch's preview only, never merged (experiments/2026-12-29-short-tutor.md).
if (standIn) mountTutorTry(chat, { store: roomLab, models: async (id) => {
	const [today, short, grader] = await Promise.all([inference.resolveModel(id, await inference.selection('a')), inference.resolveModel(id, await inference.selection('b')),
		inference.resolveModel(id, await inference.selection('a'), 'grader')]);
	if (process.env.VERCEL === '1' && (today.modelId !== 'claude-sonnet-5-5' || short.modelId !== 'claude-opus-5-6')) throw new Error(`The try needs Sonnet 5.5 and Opus 5.6, not ${today.modelId} and ${short.modelId}.`);
	return { today, short, grader };
} });
mountBrowserBridge(chat, engine, inference.selection);

export default createApp(chat, inference, skillMap, mountLibraryRoute, pageRooms ? engine.peek : undefined, roomHelp);
