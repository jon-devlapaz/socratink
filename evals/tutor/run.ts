// Runs scripted conversations through the real durable engine, tools, hooks and consent
// projection, then checks what the learner saw. The model is whatever `resolveModel`
// returns: a fake server in tests, the operator model when live.
import { routeStopReason } from './credential.ts';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Engine, EngineOptions, ModelConfig, Snapshot, TurnTokens } from '../../src/server/durable/contract.ts';
import { openEngine } from '../../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../../src/server/skill-map-store.ts';
import { operatorComplete } from '../../src/server/durable/provider.ts';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { wordCount, writtenEnding } from '../../src/learning/step.ts';
import { project } from '../../src/server/durable/browser-projection.ts';
import { cardOf, replyChecks, revealsOf, skipped, textOf, type CheckName, type CheckResult } from './checks.ts';
import { openScriptedTutor } from './scripted-tutor.ts';
import { turnedAway, type CallEnd } from './spend.ts';
import { chatText, examPrompt, type AskLearner, type Scenario, type Turn } from './scenarios.ts';

export type ScenarioResult = { scenario: string; run: number; turns: Turn[]; checks: CheckResult[];
	/** The learner's own answers to the scenario's exam, before and after the chat, kept for hand-reading. */
	exam?: { before: string; after?: string } };

// Submission errors are generic on purpose; `providerStatus` adds the HTTP status the engine logged,
// and `providerErrors` the request failures this process saw during the turn.
async function runScenario(engine: Engine, scenario: Scenario, conversationId: string, turnTimeoutMs: number,
	providerStatus: (conversationId: string, submissionId: string) => Promise<number | undefined>,
	providerErrors: () => string[], ask: AskLearner, drain: () => Promise<void>,
	judgedFor: (conversationId: string, submissionId: string) => string | undefined = () => undefined,
	pickFor: (conversationId: string, submissionId: string) => Turn['pick'] = () => undefined,
	roundsFor: (conversationId: string, submissionId: string) => Turn['rounds'] = () => undefined): Promise<Omit<ScenarioResult, 'scenario' | 'run'>> {
	const turns: Turn[] = [];
	const before = scenario.exam ? await ask(examPrompt(scenario.exam)) : undefined;
	while (turns.length < (scenario.maxTurns ?? 6)) {
		const next = await scenario.next(turns, ask);
		if (!next) break;
		const { text, cardHelp, page, goalLine, ...flags } = next;
		providerErrors();
		const started = Date.now();
		const submissionId = await engine.submit(conversationId, text, undefined, cardHelp, undefined, undefined, undefined, page, goalLine);
		// From the send to the first words or card on the learner's screen, the look for a page line included (goal-pick.ts).
		let firstWordsMs: number | undefined;
		const replyIn = (from: Snapshot) => project(conversationId, from).messages.find((m) => m.submissionId === submissionId && m.role === 'assistant');
		const state = await settled(engine, conversationId, submissionId, turnTimeoutMs, undefined, (seen) => {
			if (firstWordsMs !== undefined) return;
			const shown = replyIn(seen);
			if (textOf(shown).trim() || cardOf(shown)) firstWordsMs = Date.now() - started;
		});
		// The map and grade calls run after the reply, off its path. A real learner reads and types for
		// seconds, so they end before the next message; wait for them so the next turn sees what they stored.
		await drain();
		const submission = state.submissions.find((s) => s.id === submissionId);
		const outcome = submission?.outcome ?? 'timeout';
		const reply = replyIn(state);
		const status = outcome === 'completed' ? undefined : await providerStatus(conversationId, submissionId);
		const seen = outcome === 'completed' ? [] : [...new Set(providerErrors())];
		const error = outcome === 'completed' ? '' : [submission?.error, status ? `provider status ${status}` : undefined,
			seen.length ? `request errors: ${seen.join(' | ')}` : undefined, `after ${Date.now() - started} ms`].filter(Boolean).join(' ');
		const judged = judgedFor(conversationId, submissionId);
		const pick = pickFor(conversationId, submissionId);
		const rounds = roundsFor(conversationId, submissionId);
		turns.push({ ...flags, learner: text, outcome, reply, ...(error ? { error } : {}), ...(submission?.step ? { codeStep: submission.step.kind } : {}),
			...(submission?.step?.kind === 'room-guess' ? { guessMove: submission.step.move } : {}), ...(submission?.goalLine ? { goalKept: true as const } : {}),
			...(pick ? { pick } : {}), ...(submission?.pick && submission.goalLine ? { pickedLine: submission.goalLine } : {}), ...(firstWordsMs === undefined ? {} : { firstWordsMs }), ...(judged ? { judged } : {}), ...(rounds ? { rounds } : {}),
			...(outcome === 'completed' && writtenEnding(submission?.step) ? { shown: writtenEnding(submission?.step)! } : {}) });
		if (outcome !== 'completed') break;
	}
	const checks: CheckResult[] = [
		...turns.flatMap((turn, index) => [
			{ check: 'turn-completed' as const, status: turn.outcome === 'completed' ? 'pass' as const : 'fail' as const, turn: index,
				...(turn.outcome === 'completed' ? {} : { detail: `turn ended ${turn.outcome}${turn.error ? `: ${turn.error}` : ''}` }) },
			...(turn.reply ? replyChecks(turn.reply, turn.shown).map((c) => ({ ...c, turn: index })) : []),
		]),
		...scenario.expect(turns),
	];
	if (!scenario.exam || before === undefined) return { turns, checks };
	// A learner who answers right before any tutoring already knew it: the run cannot show teaching.
	if (scenario.exam.key.test(before)) {
		return { turns, checks: [...checks, skipped('taught-then-right', 'the learner answered right before the chat (knows too much)')], exam: { before } };
	}
	if (!turns.length || turns.at(-1)?.outcome !== 'completed') return { turns, checks, exam: { before } };
	const after = await ask(examPrompt(scenario.exam, chatText(turns)));
	const right = scenario.exam.key.test(after);
	return { turns, checks: [...checks, { check: 'taught-then-right', status: right ? 'pass' : 'fail',
		...(right ? {} : { detail: `after the chat, still not right: ${JSON.stringify(after.slice(0, 160))}` }) }], exam: { before, after } };
}

/** Waits for a turn's outcome. The wait starts at 5ms and doubles to 250ms, so a fake tutor's turn is
 * seen at once and a live turn is still read only every 250ms. */
export async function settled(engine: Engine, conversationId: string, submissionId: string, timeoutMs: number,
	wait: (ms: number) => Promise<unknown> = delay, seen: (state: Snapshot) => void = () => {}): Promise<Snapshot> {
	const until = Date.now() + timeoutMs;
	for (let ms = 5; ; ms = Math.min(ms * 2, 250)) {
		const state = await engine.snapshot(conversationId);
		seen(state);
		if (state.submissions.find((s) => s.id === submissionId)?.outcome || Date.now() > until) return state;
		await wait(ms);
	}
}

/** Each scenario `runs` times, each in a fresh conversation, on a temporary SQLite
 * database that is removed afterwards. */
export async function runEval(options: { scenarios: readonly Scenario[]; runs?: number; resolveModel: EngineOptions['resolveModel'];
	turnTimeoutMs?: number; onResult?: (result: ScenarioResult) => void; onStop?: (reason: string) => void;
	skillMap?: EngineOptions['skillMap']; logJudged?: EngineOptions['logJudged'];
	/** Writes a model-played learner's next message. Default: one plain call on the tutor's own model. */
	learner?: AskLearner;
	/** The model that plays the learner, when it is not the tutor's own (SOCRATINK_LEARNER_MODEL). */
	learnerModel?: ModelConfig;
	/** The tokens of each settled tutor turn, so a paid run can report what it used. */
	onTokens?: (tokens: TurnTokens) => void;
	/** Every model call, the tutor's, the learner's, the grader's and the map drafter's, with its tokens and how it ended. */
	onCall?: (model: string, usage: { input: number; output: number; cacheRead: number; cacheWrite: number }, end: CallEnd) => void;
	/** Asked after each conversation: true ends the run there. */
	stopWhen?: () => boolean }): Promise<ScenarioResult[]> {
	await mkdir('.cache', { recursive: true });
	const directory = await mkdtemp(resolve('.cache/tutor-eval-db-'));
	const work: Promise<void>[] = [];
	const statuses = new Map<string, number>();
	// What the judge did with each message (a grade stored, skipped or failed): a missing grade is then readable in the log.
	const judgedTurns = new Map<string, string>();
	const picks = new Map<string, NonNullable<Turn['pick']>>();
	const rounds = new Map<string, NonNullable<Turn['rounds']>>();
	// The engine writes each model call here as it ends (trace-calls.ts). Only the tutor's own replies are kept.
	const tutorCalls = new Set<string>();
	// Why the tutor's latest call failed, for a turn that fails with it: a stream that breaks after HTTP 200 shows no status. Turns run one at a time.
	let brokeOff: string | undefined;
	// Only the start of a call names its model.
	const callModels = new Map<string, string>();
	const trace: EngineOptions['trace'] = { recordInvite: async () => {}, close: async () => {}, record: async ({ name, spanId, conversationId, submissionId, attributes }) => {
		if (name === 'gen_ai.start' && attributes['socratink.operation'] === 'tutor') tutorCalls.add(spanId);
		if (name === 'gen_ai.start') callModels.set(spanId, String(attributes['gen_ai.request.model']));
		if (name !== 'gen_ai.end') return;
		const count = (key: string) => Number(attributes[key] ?? 0);
		options.onCall?.(callModels.get(spanId) ?? 'an unnamed model', { input: count('gen_ai.usage.input_tokens'), output: count('gen_ai.usage.output_tokens'), cacheRead: count('socratink.usage.cache_read_tokens'),
			cacheWrite: count('socratink.usage.cache_write_tokens') }, endOf(attributes['error.type'] !== undefined, String(attributes['socratink.error'] ?? '')));
		if (!tutorCalls.has(spanId)) return;
		// A retry that got its answer clears it. An abort is the app's own stop or the turn's time limit.
		brokeOff = attributes['error.type'] === 'error' ? `the reply broke off: ${String(attributes['socratink.error'] ?? 'no reason given').slice(0, 300)}` : undefined;
		const content = (attributes['gen_ai.output.messages'] as { content: AssistantMessage['content'] }[]).flatMap((message) => message.content);
		const key = `${conversationId}:${submissionId}`;
		rounds.set(key, [...rounds.get(key) ?? [], { text: content.flatMap((block) => block.type === 'text' ? [block.text] : []).join(''),
			tools: content.flatMap((block) => block.type === 'toolCall' ? [block.name] : []) }]);
	} };
	const keys = new Set<string>();
	const watch = watchRequestFailures(keys);
	// Chats played with a scenario's own words (firstChat) never reach the model under test, and their tokens are not its tokens.
	const played = new Set<string>();
	const scripted = options.scenarios.some((scenario) => scenario.firstChat) ? await openScriptedTutor() : undefined;
	const open = (file: string, maps?: Pick<EngineOptions, 'skillMap' | 'curatedMaps' | 'pageRooms'>) => openEngine({ target: { kind: 'sqlite', filename: join(directory, file) },
		resolveModel: async (...args) => {
			if (scripted && played.has(args[0])) return scripted.config;
			const config = await options.resolveModel(...args);
			if (config.apiKey) keys.add(config.apiKey);
			return config;
		}, keepAlive: (promise) => work.push(promise), trace, skillMap: maps?.skillMap ?? options.skillMap, curatedMaps: maps?.curatedMaps, pageRooms: maps?.pageRooms,
		logJudged: (record) => { judgedTurns.set(`${record.conversationId}:${record.submissionId}`, JSON.stringify(record.judged)); options.logJudged?.(record); },
		logPick: ({ conversationId, submissionId, outcome, latencyMs }) => { picks.set(`${conversationId}:${submissionId}`, { outcome, ms: latencyMs }); },
		logTurn: (turn) => {
			if (turn.providerStatus) statuses.set(`${turn.conversationId}:${turn.submissionId}`, turn.providerStatus);
			if (turn.tokens && !played.has(turn.conversationId)) options.onTokens?.(turn.tokens);
		} });
	const engine = await open('pi.sqlite');
	// Scenarios with a setup run on their own engine with skill maps and course maps on.
	const mapStore = options.scenarios.some((scenario) => scenario.setup) ? createSqliteSkillMapStore(join(directory, 'maps.sqlite')) : undefined;
	const mapEngine = mapStore ? await open('pi-maps.sqlite', { skillMap: mapStore, curatedMaps: true }) : undefined;
	// Page rooms are off in the app, so only the scenarios that name them run with them on.
	const pageEngine = mapStore && options.scenarios.some((scenario) => scenario.setup && scenario.pageRooms)
		? await open('pi-pages.sqlite', { skillMap: mapStore, curatedMaps: true, pageRooms: true }) : undefined;
	// The engine's work for a turn can start more work (a settled turn starts its grade), so wait until none is new.
	const drain = async () => {
		for (let seen = -1; seen !== work.length;) { seen = work.length; await Promise.allSettled(work); }
	};
	// The engine logs a turn after it settles, so wait for its work before reading.
	const providerStatus = async (conversationId: string, submissionId: string) => {
		await drain();
		return statuses.get(`${conversationId}:${submissionId}`);
	};
	const takeErrors = () => {
		const taken = [...watch.take(), ...(brokeOff ? [brokeOff] : [])];
		brokeOff = undefined;
		return taken;
	};
	const ask: AskLearner = options.learner ?? (async (prompt) => {
		const config = options.learnerModel ?? await options.resolveModel('learner:tutor-eval-model-learner');
		if (config.apiKey) keys.add(config.apiKey);
		const reply = await operatorComplete(config, normalizeContext({ messages: [{ role: 'user', content: prompt, timestamp: Date.now() }] }),
			{ signal: AbortSignal.timeout(60_000) });
		const failed = reply.stopReason === 'error' || reply.stopReason === 'aborted';
		options.onCall?.(config.modelId, reply.usage, endOf(failed, reply.errorMessage ?? ''));
		// Half an answer is not the learner's answer.
		if (failed) throw new Error(`The model learner's reply broke off (${reply.stopReason}).`);
		const text = reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('').trim();
		if (!text) throw new Error(`The model learner wrote nothing (${reply.stopReason}).`);
		return text;
	});
	const results: ScenarioResult[] = [];
	const streak = { count: 0 };
	try {
		runs: for (let run = 1; run <= (options.runs ?? 1); run += 1) {
			for (const scenario of options.scenarios) {
				let outcome: Omit<ScenarioResult, 'scenario' | 'run'>;
				try {
					// A seeded scenario gets its own learner, so each run starts on a fresh copy of the course map.
					const conversationId = scenario.setup ? `eval-${scenario.name}-${run}:room` : `learner:tutor-eval-${scenario.name}-${run}`;
					const scenarioEngine = (scenario.setup && (scenario.pageRooms ? pageEngine : mapEngine)) || engine;
					const firstChatIds: string[] = [];
					if (scenario.firstChat && scripted) {
						const first = scenario.firstChat.id(conversationId);
						played.add(first);
						for (const [learner, tutor] of scenario.firstChat.turns) {
							scripted.say(tutor);
							const sent = await scenarioEngine.submit(first, learner);
							firstChatIds.push(sent);
							const state = await settled(scenarioEngine, first, sent, 20_000);
							await drain();
							const shown = state.messages.at(-1);
							if (shown?.role !== 'assistant' || shown.text !== tutor) throw new Error(`The first chat did not play as written: ${JSON.stringify(shown?.text ?? '')}`);
						}
					}
					if (scenario.setup && mapStore) await scenario.setup(mapStore, conversationId, firstChatIds);
					outcome = await runScenario(scenarioEngine, scenario, conversationId, options.turnTimeoutMs ?? 300_000, providerStatus, takeErrors, ask, drain,
						(conversation, submission) => judgedTurns.get(`${conversation}:${submission}`), (conversation, submission) => picks.get(`${conversation}:${submission}`),
						(conversation, submission) => rounds.get(`${conversation}:${submission}`));
				} catch (error) {
					outcome = { turns: [], checks: [{ check: 'scenario-ran', status: 'fail', detail: error instanceof Error ? error.message : String(error) }] };
				}
				const result = { scenario: scenario.name, run, ...outcome };
				results.push(result);
				options.onResult?.(result);
				const stop = routeStopReason(result.checks, streak);
				if (stop) {
					options.onStop?.(stop);
					break runs;
				}
				if (options.stopWhen?.()) break runs;
			}
		}
	} finally {
		await Promise.allSettled(work);
		await engine.close();
		await mapEngine?.close();
		await pageEngine?.close();
		await mapStore?.close();
		await scripted?.close();
		watch.restore();
		await rm(directory, { recursive: true, force: true });
	}
	return results;
}

const endOf = (failed: boolean, reason: string): CallEnd => !failed ? 'answered' : turnedAway(reason) ? 'refused' : 'broken';

/** The engine keeps provider text out of its turn records, so the eval watches this
 * process's fetch calls to report why a turn failed. Turns run one at a time, so a
 * failure belongs to the turn in flight. A stream that breaks after a 2xx is not seen. */
function watchRequestFailures(keys: ReadonlySet<string>) {
	const original = globalThis.fetch;
	const failures: string[] = [];
	const redact = (text: string) => [...keys].reduce((result, key) => result.split(key).join('[redacted]'), text).slice(0, 300);
	globalThis.fetch = async (input, init) => {
		try {
			const response = await original(input, init);
			if (!response.ok) failures.push(redact(`HTTP ${response.status}: ${await response.clone().text().catch(() => '')}`));
			return response;
		} catch (error) {
			failures.push(redact(describe(error)));
			throw error;
		}
	};
	return { take: () => failures.splice(0), restore: () => { globalThis.fetch = original; } };
}

function describe(error: unknown): string {
	if (!(error instanceof Error)) return String(error);
	const cause = error.cause instanceof Error ? error.cause : undefined;
	const code = cause && 'code' in cause ? ` ${String(cause.code)}` : '';
	return cause ? `${error.message} (${cause.message}${code})` : error.message;
}

export type Counts = { pass: number; fail: number; skip: number };

export function summarize(results: readonly ScenarioResult[]): Partial<Record<CheckName, Counts>> {
	const summary: Partial<Record<CheckName, Counts>> = {};
	for (const { check, status } of results.flatMap((r) => r.checks)) {
		const counts = summary[check] ??= { pass: 0, fail: 0, skip: 0 };
		counts[status] += 1;
	}
	return summary;
}

/** One chat as plain lines for the run log: what the learner sent and what their screen showed, turn by turn.
 * A paid run's results file is an artifact that not every reader can open, so the log carries the chat itself
 * (run 49652747813: a reply with no text could not be read). Synthetic chats only: an eval has no real learner.
 * Only what the learner's screen showed is printed: no step note and no key ideas. An error is cut to its first 200 characters. */
export function transcriptLines(result: Pick<ScenarioResult, 'turns'>): string[] {
	// Every line opens on a label or a gutter, never on the chat's own words: the runner reads a log line that starts
	// with "::" as a command, and a model writes these words.
	const block = (label: string, text: string) => text.split('\n').map((line, at) => `  ${at ? '|' : label} ${line}`.trimEnd());
	return result.turns.flatMap((turn, at) => {
		const sent = [turn.codeStep && `code step ${turn.codeStep}`, turn.step, turn.autoConsent && 'card press', turn.tryOnceMore && 'try once more'].filter(Boolean).join(', ');
		const card = cardOf(turn.reply);
		const item = card?.items[0];
		const marks = revealsOf(turn.reply).map((reveal) => reveal.kind);
		const notes = [marks.length ? `marked as ${marks.join(', ')}` : '', turn.outcome === 'completed' ? '' : `ended ${turn.outcome}${turn.error ? `: ${turn.error.slice(0, 200)}` : ''}`].filter(Boolean).join('; ');
		return [
			...block(`${at + 1} learner${sent ? ` (${sent})` : ''}:`, turn.learner),
			...block(`${at + 1} tutor${notes ? ` (${notes})` : ''}:`, textOf(turn.reply) || '(no text)'),
			...(card ? block(`${at + 1} card (${card.kind}):`, [item?.prompt, ...(item?.choices.map((choice) => `- ${choice.label}`) ?? [])].filter(Boolean).join('\n')) : []),
			// The reply text above already ends on these words; this names them as code's, not the tutor's.
			...(turn.shown ? block(`${at + 1} shown by Socratink under the reply:`, turn.shown) : []),
			// Where a mark fell in the reply: a word count for each time the tutor wrote, never words the learner did not see.
			// When the reply above, less code's own words, holds fewer, code dropped some or keeps them behind a See it card.
			...(turn.rounds ? [`  ${at + 1} tutor wrote: ${turn.rounds.map((round) => [`${wordCount(round.text)} words`, ...round.tools].join(' + ')).join(', then ')}`] : []),
			// How the look for the goal's page line ended, never the line: it is the key. The results file holds it.
			...(turn.pick ? [`  ${at + 1} page line: ${turn.pick.outcome} after ${turn.pick.ms} ms; first words after ${turn.firstWordsMs ?? '(none)'} ms`] : []),
			...(turn.judged ? [`  ${at + 1} judge: ${turn.judged}`] : []),
		];
	});
}
