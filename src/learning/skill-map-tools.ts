import { randomUUID } from 'node:crypto';
import type { SkillMapStore } from '../server/skill-map-store.ts';
import { deriveMap, drawMap, judgeCheck, type DerivedMap, type RoomHelp } from './skill-map.ts';

/** draw_map and record_check (#290). Built and tested, not yet given to the tutor.
 * The server, never the tool input, supplies the submission, turn and time. */

const drawMapToolName = 'draw_map';
const recordCheckToolName = 'record_check';

/** Server facts for one tool call. */
export type SkillMapContext = {
	conversationId: string;
	/** The learner's own admitted ids: the conversation owner. */
	ownerIds: readonly string[];
	/** The learner submission this call judges. A replay after a recovered send carries the same id. */
	submissionId: string;
	turn: number;
	now: Date;
	/** Reveals and card help on rooms so far. */
	help?: readonly RoomHelp[];
};

export type SkillMapToolResult = { ok: true; output: string; map: DerivedMap } | { ok: false; output: string };

const retry = (tool: string, error: string): SkillMapToolResult =>
	({ ok: false, output: `${tool} was not saved: ${error} Fix the input and call ${tool} again.` });

export async function executeDrawMap(store: SkillMapStore, context: SkillMapContext, args: unknown): Promise<SkillMapToolResult> {
	const versions = await store.mapVersions(context.conversationId, context.ownerIds);
	const drawn = drawMap(args, randomUUID(), versions.at(-1));
	if (!drawn.ok) return retry(drawMapToolName, drawn.error);
	await store.saveMap(context.conversationId, drawn.value, context.now);
	const map = deriveMap(drawn.value, await store.checks(context.conversationId, context.ownerIds), context.help);
	return { ok: true, output: JSON.stringify(map), map };
}

export async function executeRecordCheck(store: SkillMapStore, context: SkillMapContext, args: unknown): Promise<SkillMapToolResult> {
	const current = (await store.mapVersions(context.conversationId, context.ownerIds)).at(-1);
	if (!current) return retry(recordCheckToolName, 'There is no map yet. Call draw_map first.');
	const judged = judgeCheck(args, current, context.help ?? [], context.turn);
	if (!judged.ok) return retry(recordCheckToolName, judged.error);
	await store.appendCheck(context.conversationId, current.mapId, {
		...judged.value, submissionId: context.submissionId, turn: context.turn, at: context.now.toISOString(),
	});
	const map = deriveMap(current, await store.checks(context.conversationId, context.ownerIds), context.help);
	return { ok: true, output: JSON.stringify(map), map };
}
