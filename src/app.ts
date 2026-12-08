import { waitUntil } from '@vercel/functions';
import { Hono } from 'hono';
import { createApp } from './app-factory.ts';
import { getAuthDb } from './server/auth-runtime.ts';
import { resolveDatabaseTarget } from './config/database.ts';
import { createInference } from './inference/index.ts';
import { resolveBaselineModel, resolveChatModel } from './inference/operator.ts';
import { mountBrowserBridge } from './server/durable/browser-bridge.ts';
import { mountGauntletRoute } from './server/gauntlet-route.ts';
import { mountJournalRoute } from './server/journal-route.ts';
import { openEngine } from './server/durable/engine.ts';
import { logJudged, logTurn, reportFailure } from './server/logging.ts';
import { mountLibraryRoute, mountPlacementRoute } from './server/placement-route.ts';
import { completeWith } from './server/skill-map-judge.ts';
import { mountSkillMapRoute } from './server/skill-map-route.ts';
import { createSkillMapStore } from './server/skill-map-store.ts';

const target = resolveDatabaseTarget(process.env);
const inference = createInference({ operator: () => resolveChatModel(process.env), baseline: () => resolveBaselineModel(process.env) });
// Off unless SOCRATINK_SKILL_MAP=1: each judged turn costs extra model calls (#290 slice 2).
const skillMap = process.env.SOCRATINK_SKILL_MAP === '1' ? createSkillMapStore(target) : undefined;
// Off unless SOCRATINK_CURATED_MAPS=1 (with skill maps on): Home lists the curated maps and code asks their
// placement questions (placement-route.ts); a typed first message that names one starts on its map.
const curatedMaps = process.env.SOCRATINK_CURATED_MAPS === '1';
const engine = await openEngine({ target, resolveModel: inference.resolveModel, keepAlive: waitUntil, report: reportFailure, logTurn, skillMap, logJudged, curatedMaps });
const chat = new Hono();

mountSkillMapRoute(chat, skillMap, (userId) => getAuthDb().findAliases(userId));
mountJournalRoute(chat, skillMap, engine);
if (skillMap && curatedMaps) {
	mountPlacementRoute(chat, { store: skillMap, modelFor: async (id, tutor) => {
		const config = await inference.resolveModel(id, await inference.selection(tutor));
		return { complete: completeWith(config), model: config.modelId };
	} });
}
// The voice gauntlet grades with the model this learner's tutor uses, and stores nothing (gauntlet-route.ts).
mountGauntletRoute(chat, { modelFor: async (id, tutor) => ({ complete: completeWith(await inference.resolveModel(id, await inference.selection(tutor))) }) });
mountBrowserBridge(chat, engine, inference.selection);

export default createApp(chat, inference, skillMap, skillMap && curatedMaps ? mountLibraryRoute : undefined);
