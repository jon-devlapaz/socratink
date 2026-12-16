import { randomUUID } from 'node:crypto';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { Harness, LiveDoc, ROOT_CONVERSATION_ID, type ContextEdit, type Conversation, type Cursor, type EntryRecord, type SubmissionId } from '@earendil-works/pi-durable';
import { gradedKind, inputKind, type Engine, type EngineOptions, type JudgeRecord, type InputData, type ModelSelection, type Snapshot, type TurnRecord, type TurnTokens } from './contract.ts';
import { resolveCardAnswer, resolveCardHelp } from './card-hint.ts';
import { productRegistry } from './extension.ts';
import { feedbackExtension } from './feedback-extension.ts';
import { hiddenQuestionRounds, readSnapshot } from './projection.ts';
import { conversationModels, modelRef, providerHttpStatus } from './provider.ts';
import { choseSeeIt, choseTryOnceMore, rejectedTryOnceMoreEdits } from './reveal-consent.ts';
import { steeringMessages } from '../../config/chat-message.ts';
import { assistantTurnHasVisibleContent } from '../../ui/assistant-text.ts';
import { nextStep, type Graded, type Step } from '../../learning/step.ts';
import type { Check } from '../../learning/skill-map.ts';
import { hidesToolCallJson } from '../../learning/learner-text.ts';
import { curatedStartStep } from '../curated-start.ts';
import { dueOpeningStep, roomNextStep, roomOpeningStep } from '../room-start.ts';
import { dueCheckStep } from '../due-check.ts';
import { createDurableStorage, type OwnedStorage, type ReadStorage } from './storage.ts';
import { completeWith, judgeSubmission, type JudgeFacts } from '../skill-map-judge.ts';
import { recordJudged } from '../trace-calls.ts';
import { mapUseFor, type SkillMapStore } from '../skill-map-store.ts';

const steeringTexts = new Set<string>(Object.values(steeringMessages));

export class DueLookupError extends Error {
	constructor() { super('Your map could not be checked. Please try again.'); }
}

export class DurableBusyError extends Error {
	constructor() { super('This conversation is busy.'); this.name = 'DurableBusyError'; }
}
type Owner = { storage: OwnedStorage; harness: Harness; root: Conversation; modelId: () => string | undefined;
	/** Returns the tokens counted since the last call, and starts the next count. */
	takeTokens: () => TurnTokens | undefined;
	/** Names the learner turn that the next model calls belong to, for their trace rows. */
	setSubmission: (submissionId: string) => void;
	stop: () => Promise<void>; done?: Promise<void>; interrupted: boolean };

export async function openEngine(options: EngineOptions): Promise<Engine> {
	const manager = createDurableStorage(options.target);
	const active = new Map<string, Owner>();
	const opening = new Map<string, Promise<Owner | undefined>>();
	const retryAfter = new Map<string, ReturnType<typeof setTimeout>>();
	/** Grades made before the reply (gradeAhead), by conversation and submission, until the judge stores them after it. */
	const held = new Map<string, Promise<Check | undefined>>();
	let closed = false;
	const report: NonNullable<EngineOptions['report']> = (category, detail) => {
		bestEffort(() => options.report?.(category, detail));
	};
	/** Grade first: the answer to a written room question is graded before the tutor's reply, so the reply's note
	 * carries the verdict and the feedback cannot disagree with the stored grade. The reply waits at most
	 * `gradeAheadMs`; after that it goes on with today's note, and the same call still gives the grade that is stored.
	 * Nothing is stored here: a reply that fails leaves no grade, as before. */
	async function gradeAhead(id: string, state: Snapshot): Promise<Graded | undefined> {
		const store = options.skillMap;
		const pending = state.submissions.find((entry) => !entry.outcome);
		if (!store || !pending) return undefined;
		const started = Date.now();
		const key = `${id}:${pending.id}`;
		let grading = held.get(key);
		if (!grading) {
			grading = (async () => {
				const config = await options.resolveModel(id);
				const scope = options.trace && { store: options.trace, conversationId: id, submissionId: pending.id, operation: 'skill_map' as const };
				let check: Check | undefined;
				await judgeSubmission({ store, complete: completeWith(config, scope), conversationId: id, submissionId: pending.id, model: config.modelId,
					snapshot: { ...state, submissions: state.submissions.map((entry) => entry === pending ? { ...entry, outcome: 'completed' as const } : entry) },
					hold: (made) => { check = made; } });
				return check;
			})().catch(() => undefined);
			held.set(key, grading);
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<'late'>((resolve) => { timer = setTimeout(resolve, options.gradeAheadMs ?? gradeAheadMs, 'late'); });
		const check = await Promise.race([grading, late]).finally(() => clearTimeout(timer));
		const status = check === 'late' ? 'late' : check ? 'graded' : 'none';
		bestEffort(() => options.logGradeAhead?.({ conversationId: id, submissionId: pending.id, ms: Date.now() - started, status }));
		return check === 'late' || !check ? undefined : { result: check.result, ...(check.misconception ? { misconception: check.misconception } : {}) };
	}
	async function snapshot(id: string): Promise<Snapshot> {
		const reader = await manager.read(id);
		try { return await readSnapshot(reader); } finally { await reader.close(context); }
	}
	function follow(id: string) {
		let reader: Promise<ReadStorage> | undefined;
		return {
			async snapshot() {
				if (reader) await (await reader).refresh();
				else reader = manager.read(id);
				const value = await readSnapshot(await reader);
				if (value.submissions.some((entry) => !entry.outcome)) await recover(id);
				return value;
			},
			async close() { await (await reader?.catch(() => undefined))?.close(context); },
		};
	}
	function claim(id: string): Promise<Owner | undefined> {
		if (closed) return Promise.reject(new Error('Engine is closed.'));
		if (active.has(id) || opening.has(id)) return Promise.resolve(undefined);
		const pending = (async () => {
			const storage = await manager.acquire(id);
			if (!storage) return undefined;
			try {
				const owner = await openOwner(id, storage, options, () => report('submission_recovery', { conversationId: id }), (state) => gradeAhead(id, state));
				active.set(id, owner);
				return owner;
			} catch (error) { await storage.close(context); throw error; }
		})();
		opening.set(id, pending);
		void pending.finally(() => opening.delete(id)).catch(() => {});
		return pending;
	}
	function run(id: string, owner: Owner, submissionId: SubmissionId) {
		let cancellation: Promise<void> | undefined;
		let cancelled = false;
		let failed = false;
		const started = Date.now();
		owner.takeTokens();
		owner.setSubmission(String(submissionId));
		let ended: Pick<TurnRecord, 'status' | 'model' | 'providerStatus'> = { status: 'unsettled' };
		const reportFailed = () => {
			if (failed || owner.interrupted) return;
			failed = true;
			report('submission_failed', { conversationId: id, submissionId: String(submissionId),
				model: ended.model ?? owner.modelId(), providerStatus: ended.providerStatus });
		};
		const checkCancellation = () => {
			if (cancellation || cancelled || owner.interrupted) return;
			cancellation = (async () => {
				if (await owner.storage.cancelThrough() >= submissionId) {
					cancelled = true;
					await owner.root.abort(context);
				}
			})().finally(() => { cancellation = undefined; });
			void cancellation.catch(() => {});
		};
		const poll = setInterval(checkCancellation, 100);
		const timer = setTimeout(() => { owner.interrupted = true; void owner.stop().catch(() => {}); }, options.executionMs ?? 240_000);
		const done = owner.done = (async () => {
			try {
				checkCancellation();
				await owner.root.waitForIdle(context);
				if (!owner.interrupted) {
					const turn = await readSnapshot(owner.storage);
					const submission = turn.submissions.find((entry) => entry.id === String(submissionId));
					const reply = turn.messages.findLast((m) => m.role === 'assistant' && m.submissionId === submission?.id);
					ended = { status: submission?.outcome ?? 'unsettled', model: reply?.metadata?.socratink?.routedModel ?? owner.modelId() };
					if (submission?.outcome === 'completed' && options.skillMap) judge(id, turn, submission.id, options.skillMap);
					// The learner never sees a tool input written as text, so count it: the eval cannot.
					if (submission?.outcome === 'completed' && reply && hidesToolCallJson(reply.text)) {
						report('tool_text_hidden', { conversationId: id, submissionId: submission.id, model: ended.model });
					}
					if (submission?.outcome === 'failed') {
						const recent = await owner.storage.scanEntries({ conversationId: ROOT_CONVERSATION_ID, order: 'descending' }, 20, undefined, context);
						const reply = recent.items.flatMap((entry) => [...(entry.model ?? [])].reverse())
							.find((message) => message.role === 'assistant' && message.stopReason === 'error');
						const status = reply?.role === 'assistant' ? providerHttpStatus(reply.errorMessage) : undefined;
						if (status) ended.providerStatus = status;
						reportFailed();
					}
				}
			} catch { ended = { status: 'error' }; reportFailed(); }
			finally {
				clearInterval(poll); clearTimeout(timer);
				held.delete(`${id}:${String(submissionId)}`);
				bestEffort(() => options.logTurn?.({ conversationId: id, submissionId: String(submissionId), latencyMs: Date.now() - started,
					...ended, ...(owner.interrupted ? { status: 'interrupted' } : {}), ...tokensOf(owner) }));
				await cancellation?.catch(() => {});
				await owner.stop().catch(reportFailed);
				if (active.get(id) === owner) active.delete(id);
			}
		})();
		bestEffort(() => options.keepAlive?.(done));
	}
	/** Best effort and off the turn's path: a failed map or grade call never fails the turn. A call the provider
	 * fails is made once more. In a room, the answer before this one is graded first when it has no grade yet,
	 * as after a function that stopped before its grade was stored (audit, 2026-12-15). */
	function judge(id: string, snapshot: Snapshot, submissionId: string, store: SkillMapStore) {
		const turn = snapshot.submissions.findIndex((entry) => entry.id === submissionId);
		// The grade made before this reply, if one was (gradeAhead): still pending when it missed the limit, and then awaited here.
		const ahead = held.get(`${id}:${submissionId}`);
		const one = async (target: string, at: number, catchUp: boolean) => {
			// A turn with nothing to judge, such as a diagnostic answer before the map, logs nothing.
			const scope = options.trace && { store: options.trace, conversationId: id, submissionId: target };
			// Why the judge decided as it did goes on the trace only: the app log line keeps outcomes alone.
			const facts: JudgeFacts = {};
			const log = async (judged: JudgeRecord['judged'], error?: unknown) => {
				if (catchUp && !('grade' in judged && judged.grade === 'recorded')) return;
				if (Object.keys(judged).length > 0) bestEffort(() => options.logJudged?.({ conversationId: id, submissionId: target, turn: at, judged }));
				if (scope) await recordJudged(scope, { ...judged, ...facts, ...(catchUp ? { 'socratink.grade.caught_up': true } : {}),
					...(error instanceof Error ? { 'error.type': error.name, 'socratink.error': error.message } : {}) });
			};
			const config = await options.resolveModel(id);
			const attempt = () => judgeSubmission({ store, complete: completeWith(config, scope && { ...scope, operation: 'skill_map' }),
				conversationId: id, snapshot, submissionId: target, model: config.modelId, catchUp, why: (found) => { Object.assign(facts, found); },
				...(ahead && target === submissionId ? { held: ahead } : {}) });
			await attempt().catch(attempt).then((judged) => log(judged), (error: unknown) => log({ error: true }, error));
		};
		const earlier = snapshot.submissions[turn - 1];
		const judging = (earlier ? one(earlier.id, turn - 1, true).catch(() => {}) : Promise.resolve()).then(() => one(submissionId, turn, false))
			.catch(() => { bestEffort(() => options.logJudged?.({ conversationId: id, submissionId, turn, judged: { error: true } })); });
		bestEffort(() => options.keepAlive?.(judging));
	}
	async function recover(id: string) {
		if (closed || active.has(id) || opening.has(id) || retryAfter.has(id)) return;
		const owner = await claim(id);
		if (!owner) {
			retryAfter.set(id, setTimeout(() => retryAfter.delete(id), 1_000));
			return;
		}
		try {
			const pending = (await readSnapshot(owner.storage)).submissions.find((entry) => !entry.outcome);
			if (!pending) { await owner.stop(); active.delete(id); return; }
			report('submission_recovery', { conversationId: id, submissionId: pending.id });
			run(id, owner, Number(pending.id) as SubmissionId);
		} catch (error) { await owner.stop(); active.delete(id); throw error; }
	}
	return {
		async submit(id, text, selection, help, answer) {
			const owner = await claim(id);
			if (!owner) throw new DurableBusyError();
			try {
				const state = await readSnapshot(owner.storage);
				const pending = state.submissions.find((entry) => !entry.outcome);
				if (pending) {
					report('submission_recovery', { conversationId: id, submissionId: pending.id });
					run(id, owner, Number(pending.id) as SubmissionId);
					throw new DurableBusyError();
				}
				// The same typed words right after a completed, visible reply usually mean the
				// browser lost the first send's receipt (#257). Count it to learn whether that
				// happens. Steering buttons repeat by design, and the browser retries a reply it
				// shows as empty, so neither counts. The browser's own rule decides "empty".
				const last = state.submissions.at(-1);
				const repeated = !help && !answer && last?.outcome === 'completed' && last.text === text
					&& !steeringTexts.has(text) && state.messages.some((message) => message.role === 'assistant'
						&& message.submissionId === last.id && assistantTurnHasVisibleContent(message));
				const requestId = randomUUID();
				const tryOnceMore = choseTryOnceMore(state, text);
				const cardHelp = help && resolveCardHelp(state, text, help);
				const cardAnswer = answer && resolveCardAnswer(state, text, answer);
				const step = state.submissions.length === 0 && options.skillMap
					? await openingStep(options.skillMap, id, text, options.curatedMaps === true)
					: (options.skillMap && options.curatedMaps === true ? await bounded(roomNextStep(options.skillMap, id, state, { text, cardHelp, tryOnceMore, seeIt: choseSeeIt(state, text) })) : undefined)
						?? nextStep(state, { text, cardHelp, tryOnceMore });
				const use = options.skillMap ? await bounded(mapUseFor(options.skillMap, id)) : undefined;
				const input = { type: 'input', content: text, whenBusy: 'reject', requestId,
					entry: { kind: inputKind, data: { requestId, revealConsent: true,
						...(cardHelp ? { cardHelp } : {}), ...(cardAnswer ? { cardAnswer } : {}), ...(step ? { step } : {}), ...(use ? { use } : {}),
						...(tryOnceMore ? { tryOnceMore: true } : {}), ...(selection ? { selection } : {}) } } } as const;
				const previous = state.submissions.at(-1);
				const canceled = previous?.outcome === 'aborted';
				const edits = canceled ? await canceledTurnEdits(owner.root)
					: previous?.tryOnceMore ? await rejectedTryOnceMoreEdits(owner.root, previous, context) : await hiddenRoundEdits(owner.root);
				const submissionId = edits.length ? await owner.root.commit(async (tx) => {
					const submitted = await owner.root.submit(tx, input);
					await tx.appendEntry(owner.root.id, { kind: canceled ? 'socratink.canceled-turn-context' : previous?.tryOnceMore ? 'socratink.try-once-more-context' : 'socratink.hidden-round-context', edits });
					return submitted;
				}, context) : (await owner.root.submit(input, context)).id;
				run(id, owner, submissionId);
				if (repeated) report('repeated_send', { conversationId: id, submissionId: last.id });
				// The tutor asked twice in one reply and the learner saw one question: count it, as it breaks one-question.
				if (previous && !canceled && !previous.tryOnceMore && edits.length) report('question_round_hidden', { conversationId: id, submissionId: previous.id });
				return String(submissionId);
			} catch (error) {
				if (error instanceof DueLookupError) report('due_lookup_failed', { conversationId: id });
				if (!owner.done) { await owner.stop(); active.delete(id); }
				throw error;
			}
		},
		async snapshot(id) {
			const follower = follow(id);
			try { return await follower.snapshot(); } finally { await follower.close(); }
		},
		follow,
		async abort(id, submissionId) {
			// Cancel through this submission only: a later one, such as a reply another
			// tab started after this one settled, keeps running.
			const pending = (await snapshot(id)).submissions.some((entry) => entry.id === submissionId && !entry.outcome);
			if (!pending) return false;
			await manager.cancel(id, Number(submissionId));
			await recover(id);
			return true;
		},
		async close() {
			if (closed) return;
			closed = true;
			for (const timer of retryAfter.values()) clearTimeout(timer);
			retryAfter.clear();
			await Promise.allSettled(opening.values());
			await Promise.all([...active.values()].map(async (owner) => {
				owner.interrupted = true;
				await owner.stop(); await owner.done;
			}));
			await manager.close();
		},
	};
}

async function openOwner(id: string, storage: OwnedStorage, options: EngineOptions, reportRetry: () => void,
	gradeAhead: (state: Snapshot) => Promise<Graded | undefined>): Promise<Owner> {
	let root: Conversation;
	let modelId: string | undefined;
	let tokens: TurnTokens | undefined;
	let submissionId: string | undefined;
	const models = conversationModels(options, id, async (): Promise<ModelSelection | undefined> => {
		let cursor: Cursor | undefined;
		do {
			const page = await root.entries({ order: 'descending' }, 100, cursor, context);
			const input = page.items.find((entry) => entry.kind === inputKind);
			if (input) return (input.data as InputData).selection;
			cursor = page.next;
		} while (cursor);
		return undefined;
	}, (config) => { modelId = config.modelId; }, (used) => {
		tokens = { input: (tokens?.input ?? 0) + used.input, output: (tokens?.output ?? 0) + used.output,
			cacheRead: (tokens?.cacheRead ?? 0) + used.cacheRead, cacheWrite: (tokens?.cacheWrite ?? 0) + used.cacheWrite,
			reasoning: (tokens?.reasoning ?? 0) + used.reasoning };
	}, () => submissionId);
	const registry = productRegistry(() => readSnapshot(storage, { showEmptyHintNotice: false }),
		options.skillMap && options.curatedMaps === true ? async () => {
			const graded = await gradeAhead(await readSnapshot(storage));
			// The grade goes into the turn before the reply, so what code shows under the reply (one more check after a miss)
			// reads the same on every later read. If it cannot be written, the reply goes on as with no grade.
			if (graded) await root.commit((tx) => tx.appendEntry(root.id, { kind: gradedKind, data: { result: graded.result } }), context);
			return graded;
		} : undefined);
	const feedback = await feedbackExtension(id);
	if (feedback) registry.install(feedback);
	const harness = await Harness.open(storage, { models, registry,
		settings: { compaction: { enabled: false }, stream: { maxRetries: 0 },
			retry: { maxRetries: 2, baseDelayMs: 2_000 }, progress: { persistWithinMs: 50 } },
	}, context);
	try {
		root = await harness.root(context, { agent: { model: modelRef, maxTurns: 8 } });
		let lastRetry: string | undefined;
		const observation = await harness.observeDoc(LiveDoc, root.id, {
			advance(call) {
				if (call.kind !== 'value') return;
				const live = call.value;
				if (!live.generation?.retry) return;
				const key = `${live.run?.taskId}:${live.generation.attempt}`;
				if (key !== lastRetry) { lastRetry = key; queueMicrotask(reportRetry); }
			},
			end() {},
		}, context);
		const initial = observation?.value;
		if (initial?.generation?.retry) lastRetry = `${initial.run?.taskId}:${initial.generation.attempt}`;
		else if (initial?.run) {
			const task = await harness.getTask(initial.run.taskId, context);
			const checkpoint = task?.state.checkpoint;
			// Pi charges this interrupted request as a retry when scheduling resumes.
			if (task?.restarts !== undefined && checkpoint && typeof checkpoint === 'object' && !Array.isArray(checkpoint)
				&& (checkpoint.phase === 'request' || checkpoint.phase === 'poll') && typeof checkpoint.attempt === 'number') {
				lastRetry = `${task.id}:${checkpoint.attempt}`;
			}
		}
	}
	catch (error) { await harness.close(context); throw error; }
	let closing: Promise<void> | undefined;
	return { storage, harness, root, interrupted: false, modelId: () => modelId,
		takeTokens: () => { const taken = tokens; tokens = undefined; return taken; },
		setSubmission: (id) => { submissionId = id; },
		stop: () => closing ??= harness.close(context) };
}

function tokensOf(owner: Owner): Pick<TurnRecord, 'tokens'> {
	const tokens = owner.takeTokens();
	return tokens ? { tokens } : {};
}

function bestEffort(hook: () => void) {
	try { hook(); } catch {}
}

const openingStepMs = 2_000;
/** The longest a reply waits for its answer's grade. A guess until it is measured (experiments/2026-12-16-grade-first.md). */
const gradeAheadMs = 4_000;

/** A missing due decision is not a decision that nothing is due. Do not admit a request
 * that could be graded as a lesson answer. Keep the optional study lookup best effort. */
async function openingStep(store: SkillMapStore, id: string, text: string, curated: boolean): Promise<Step | undefined> {
	let checked = false;
	const step = await bounded((async () => {
		const due = await dueCheckStep(store, id);
		checked = true;
		if (due) return dueOpeningStep(due, { text });
		return (curated ? await roomOpeningStep(store, id, { text }) ?? await curatedStartStep(store, id, text) : undefined);
	})());
	if (!checked) throw new DueLookupError();
	return step;
}

/** A map read while the conversation is claimed: a slow or failed read gives nothing, and the turn goes on without it. */
async function bounded<T>(read: Promise<T | undefined>): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, openingStepMs, undefined); });
	try { return await Promise.race([read.catch(() => undefined), late]); } finally { clearTimeout(timer); }
}

/** A round of the last turn that the learner never saw, because it only asked a question again, leaves the
 * tutor's history too: the tutor then reads the question the learner answered (audit, 2026-12-15). */
async function hiddenRoundEdits(root: Conversation): Promise<ContextEdit[]> {
	const turn: EntryRecord[] = [];
	let cursor: Cursor | undefined;
	scan: do {
		const page = await root.entries({ order: 'descending' }, 100, cursor, context);
		for (const entry of page.items) {
			turn.unshift(entry);
			if (entry.kind === inputKind) break scan;
		}
		cursor = page.next;
	} while (cursor);
	return hiddenQuestionRounds(turn).map((target) => ({ action: 'omit', target }));
}

/** The learner took a canceled turn back, so the tutor never reads its message
 * or its partial reply. The learner still sees both in the transcript (#124). */
async function canceledTurnEdits(root: Conversation): Promise<ContextEdit[]> {
	const edits: ContextEdit[] = [];
	let cursor: Cursor | undefined;
	do {
		const page = await root.entries({ order: 'descending' }, 100, cursor, context);
		for (const entry of page.items) {
			if (entry.model?.length) edits.push({ action: 'omit', target: entry.id });
			if (entry.kind === inputKind) return edits;
		}
		cursor = page.next;
	} while (cursor);
	return edits;
}
