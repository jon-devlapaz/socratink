// `pnpm eval:map:early [--gateway] [--dry-run]`: is a skill map drafted early good enough to build on?
// Part A: each first message in evals/skill-map/early/first-messages.json gets the tutor's first reply,
// then a map drafted from that one exchange. Part B: each saved Sol chat in sol-chats.json gets a map
// drafted from its first exchange and one drafted where today's trigger fires (the tutor's text map, or
// the 5th learner message). Every call is timed. Jon rates the drafts; this script only collects them.
//
// It loads .env files (the main checkout's too, from a worktree). The default model is the production
// tutor: SOCRATINK_TUTOR_MODEL (gpt-6.2-sol if unset) with JON_LOCAL_API_KEY. --gateway uses
// AI_GATEWAY_API_KEY instead. Before any paid call it checks the key with one free request and stops on
// a refusal. It never prints a credential. This calls a paid model: ask Jon first.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { modelConfig } from '../../src/inference/index.ts';
import { resolveChatModel } from '../../src/inference/operator.ts';
import { systemPrompt } from '../../src/learning/chat-policy.ts';
import { draftMap, showsSkillMap, type Draft, type Exchange } from '../../src/learning/skill-map-grader.ts';
import { operatorComplete } from '../../src/server/durable/provider.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { completeWith } from '../../src/server/skill-map-judge.ts';
import { loadEvalEnvironment, modelRouteProblem } from './credential.ts';

type FirstMessage = { id: string; text: string };
type SavedChat = { id: string; exchanges: Exchange[] };
const fixtures = new URL('../skill-map/early/', import.meta.url);
/** Today's backup trigger in skill-map-judge.ts: the learner's 5th message. */
const fallbackIndex = 4;
const stopAfterFailures = 5;
const gatewaySol = 'openai/gpt-6.2-sol';

/** The learner message index where today's judge would first draw the map, or -1 if it never would. */
export function triggerIndex(exchanges: readonly Exchange[]): number {
	const shown = exchanges.findIndex((exchange, index) => index >= 1 && showsSkillMap(exchange.tutor ?? ''));
	if (shown >= 0) return shown;
	return exchanges.length > fallbackIndex ? fallbackIndex : -1;
}

/** Why the key can't be used, or undefined. The Responses route (gpt-6 models) refuses the chat
 * completions probe, so it lists models instead: free, and a bad key still gets 401. */
export async function keyProblem(config: ModelConfig, request: typeof fetch = fetch): Promise<string | undefined> {
	if (config.api !== 'openai-responses') return modelRouteProblem(config, request);
	const response = await request(`${config.baseUrl!.replace(/\/$/u, '')}/models`, {
		headers: { authorization: `Bearer ${config.apiKey ?? ''}` }, signal: AbortSignal.timeout(30_000) }).catch((error: Error) => error);
	if (response instanceof Error) return `The model route did not answer: ${response.message}.`;
	if (response.ok) return undefined;
	return response.status === 401
		? `OpenAI refused the key in JON_LOCAL_API_KEY (HTTP 401). Make a new key at platform.openai.com > API keys and put it in .env as JON_LOCAL_API_KEY.`
		: `The model route refused a free key check (HTTP ${response.status}) for ${config.modelId}.`;
}

function summary(draft: Draft | { ok: false; problems: string[]; attempts: number }) {
	if (!draft.ok) return { failed: draft.problems };
	return 'skipped' in draft ? { skipped: true } : { map: draft.map, placements: draft.placements };
}

async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
	const start = Date.now();
	return { value: await work(), ms: Date.now() - start };
}

async function main() {
	const { values } = parseArgs({ options: { gateway: { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false } } });
	const loaded = loadEvalEnvironment();
	if (values.gateway) {
		process.env.VERCEL = '1';
		delete process.env.SOCRATINK_TUTOR_MODEL;
	} else {
		process.env.SOCRATINK_TUTOR_MODEL ||= 'gpt-6.2-sol';
	}
	const operator = resolveChatModel(process.env);
	if (!operator) {
		console.error(values.gateway ? 'No AI_GATEWAY_API_KEY in .env.' : 'No JON_LOCAL_API_KEY in .env. Add your OpenAI key there.');
		process.exit(2);
	}
	const config = modelConfig(values.gateway ? { ...operator, modelId: gatewaySol, fallbackModelIds: [] } : operator);
	const firstMessages = JSON.parse(await readFile(new URL('first-messages.json', fixtures), 'utf8')) as FirstMessage[];
	const chats = JSON.parse(await readFile(new URL('sol-chats.json', fixtures), 'utf8')) as SavedChat[];
	console.log(`Env files: ${loaded.join(', ') || 'none'}`);
	console.log(`Model: ${config.modelId}. Part A: ${firstMessages.length} first messages (${firstMessages.length * 2} calls). `
		+ `Part B: ${chats.length} chats (up to ${chats.length * 2} calls). A rejected draft is asked once more.`);
	const problem = await keyProblem(config);
	if (problem) {
		console.error(`Not run: ${problem}`);
		process.exit(2);
	}
	console.log('Key check: accepted.');
	if (values['dry-run']) return;

	const complete = completeWith(config);
	const draft = (exchanges: Exchange[]) => timed(() => draftMap(complete, exchanges)
		.catch((error: Error) => ({ ok: false as const, problems: [error.message], attempts: 0 })));
	let failures = 0;
	const count = (failed: boolean) => {
		failures = failed ? failures + 1 : 0;
		if (failures >= stopAfterFailures) throw new Error(`${stopAfterFailures} calls in a row failed. Stopped.`);
	};
	const partA = [];
	for (const message of firstMessages) {
		const reply = await timed(() => operatorComplete(config, normalizeContext({ systemPrompt,
			messages: [{ role: 'user', content: message.text, timestamp: Date.now() }] }), { signal: AbortSignal.timeout(90_000) }));
		const tutor = reply.value.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
		count(!tutor);
		const drafted = await draft([{ learner: message.text, tutor }]);
		count(!drafted.value.ok);
		partA.push({ ...message, tutor, tutorMs: reply.ms, usage: reply.value.usage, draftMs: drafted.ms, draft: summary(drafted.value) });
		console.log(`A ${message.id}: reply ${reply.ms} ms, draft ${drafted.ms} ms, ${Object.keys(summary(drafted.value))[0]}`);
	}
	const partB = [];
	for (const chat of chats) {
		const trigger = triggerIndex(chat.exchanges);
		const early = await draft(chat.exchanges.slice(0, 1));
		count(!early.value.ok);
		const late = trigger < 0 ? undefined : await draft(chat.exchanges.slice(0, trigger + 1));
		if (late) count(!late.value.ok);
		partB.push({ id: chat.id, trigger, early: { ms: early.ms, ...summary(early.value) }, ...(late ? { late: { ms: late.ms, ...summary(late.value) } } : {}) });
		console.log(`B ${chat.id}: early ${early.ms} ms, trigger at message ${trigger + 1}, late ${late?.ms ?? '-'} ms`);
	}
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/skill-map-early-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`;
	await writeFile(file, JSON.stringify({ model: config.modelId, partA, partB }, null, 2));
	console.log(`Results: ${file}`);
}

if (process.argv[1]?.endsWith('evals/tutor/skill-map-early.ts')) await main();
