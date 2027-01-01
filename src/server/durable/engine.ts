import { randomUUID } from 'node:crypto';
import { awaitWithContext, BACKGROUND_CONTEXT as context, type Context } from '@earendil-works/chord/context';
import { Harness, LiveDoc, ROOT_CONVERSATION_ID, type ContextEdit, type Conversation, type Cursor, type EntryRecord, type SubmissionId } from '@earendil-works/pi-durable';
import { inputKind, markKind, type EngineOptions, type JudgeRecord, type InputData, type ModelRole, type OpenedEngine, type Snapshot, type TurnRecord, type TurnTokens } from './contract.ts';
import { resolveCardAnswer, resolveCardHelp } from './card-hint.ts';
import { productRegistry } from './extension.ts';
import { findGoalLine, typedGoal } from './goal-pick.ts';
import { pageLead } from './learner-page.ts';
import { opensOnEarlierWork, pageFirstChat, roomHandover } from '../room-handover.ts';
import { feedbackExtension } from './feedback-extension.ts';
import { hiddenQuestionRounds, readSnapshot, tutorNoteEdits } from './projection.ts';
import { conversationModels, modelRef, providerErrorType, providerHttpStatus } from './provider.ts';
import { consentChoice, rejectedTryOnceMoreEdits } from './reveal-consent.ts';
import { steeringMessages } from '../../config/chat-message.ts';
import { assistantTurnHasVisibleContent } from '../../ui/assistant-text.ts';
import { beforeExplain, keptGoalLine } from '../../learning/page-room.ts';
import { keepsRevealBack, nextStep, openDueCheck, openFixedQuestion, writtenDue, type Step, type StepInput } from '../../learning/step.ts';
import { hidesToolCallJson } from '../../learning/learner-text.ts';
import { onlyAsksToBeTold } from '../../learning/give-up.ts';
import { saysDontKnow } from '../../learning/skill-map-grader.ts';
import { askedExplain, closesQuestion, isAnswer, type RoomMark } from '../../learning/short-tutor.ts';
import { dueAnswerOrHelp, opensWrittenRoom, roomNextStep, roomOpeningStep, shownQuestion, stepWithoutMap } from '../room-start.ts';
import { againId } from '../../learning/ask-again.ts';
import { dueCheckStep } from '../due-check.ts';
import { userIdFromConversationId } from '../../config/session.ts';
import { createDurableStorage, type OwnedStorage, type ReadStorage } from './storage.ts';
import { completeWith, judgeSubmission, markSubmission, type JudgeFacts } from '../skill-map-judge.ts';
import { recordJudged } from '../trace-calls.ts';
import { learnerOfConversation, storeForConversation } from '../learner-ids.ts';
import { mapUseFor, type SkillMapStore } from '../skill-map-store.ts';

const steeringTexts = new Set<string>(Object.values(steeringMessages));

export class DueLookupError extends Error {
	constructor() { super('Your map could not be checked. Please try again.'); }
}

/** The question on the learner's screen is no longer the one this message would answer. */
export class OpeningChangedError extends Error {
	constructor(message = 'This room\'s question changed while this page was open. Read the question now on your screen, then send your answer again.') { super(message); }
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

export async function openEngine(options: EngineOptions): Promise<OpenedEngine> {
	const manager = createDurableStorage(options.target);
	const active = new Map<string, Owner>();
	const opening = new Map<string, Promise<Owner | undefined>>();
	const retryAfter = new Map<string, ReturnType<typeof setTimeout>>();
	let closed = false;
	const closing = new AbortController();
	const report: NonNullable<EngineOptions['report']> = (category, detail) => {
		bestEffort(() => options.report?.(category, detail));
	};
	async function snapshot(id: string, forCredit = false): Promise<Snapshot> {
		const reader = await manager.read(id);
		try { return await readSnapshot(reader, { forCredit }); } finally { await reader.close(context); }
	}
	/** Another chat of the learner's, as a grade reads it. It only looks, so an unfinished reply there is not started again. */
	const readChat = (id: string) => snapshot(id, true);
	/** What came before this room, read for one request to the tutor. The learner is resolved each time, so work that has moved to another
	 * account since the room opened is no longer told, and neither is any when that cannot be established. */
	async function earlierWork(id: string): Promise<string | undefined> {
		if (!options.skillMap) return undefined;
		const base = options.skillMap;
		const state = await snapshot(id);
		const short = state.submissions.find(({ outcome }) => !outcome)?.short;
		if (short && !closesQuestion(state)) return undefined;
		const read = await bounded(storeForConversation(base, id, options.learnerIds).then((store) => (short ? pageFirstChat : roomHandover)(store, id, (chat) => snapshot(chat))));
		if (!read.ok) report('room_handover_failed', { conversationId: id });
		return read.ok ? read.value : undefined; // guard-ok: hidden-failure: reported on the line above, and an unproven owner must not be told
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
				const owner = await openOwner(id, storage, options, () => report('submission_recovery', { conversationId: id }), () => earlierWork(id), (turn) => markFirst(id, turn));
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
		let ended: Pick<TurnRecord, 'status' | 'model' | 'providerStatus' | 'providerError'> = { status: 'unsettled' };
		const reportFailed = () => {
			if (failed || owner.interrupted) return;
			failed = true;
			report('submission_failed', { conversationId: id, submissionId: String(submissionId),
				model: ended.model ?? owner.modelId(), providerStatus: ended.providerStatus,
				...(ended.providerError ? { providerError: ended.providerError } : {}) });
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
					// On a later check the grade pass still runs, so an earlier answer left ungraded is caught up. The stopped or failed
					// answer itself is never graded (no result beats a guessed one) and its question stays open (skill-map-engine.test.mjs).
					const opened = turn.submissions[0]?.step;
					const laterCheck = opened?.kind === 'due-check' || (opened?.kind === 'room-help' && opened.due !== undefined);
					if (submission?.outcome && options.skillMap && (submission.outcome === 'completed' || laterCheck)) judge(id, turn, submission.id, options.skillMap);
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
						const kind = reply?.role === 'assistant' ? providerErrorType(reply.errorMessage) : undefined;
						if (kind) ended.providerError = kind;
						reportFailed();
					}
				}
			} catch { ended = { status: 'error' }; reportFailed(); }
			finally {
				clearInterval(poll); clearTimeout(timer);
				bestEffort(() => options.logTurn?.({ conversationId: id, submissionId: String(submissionId), latencyMs: Date.now() - started,
					...ended, ...(owner.interrupted ? { status: 'interrupted' } : {}), ...tokensOf(owner) }));
				await cancellation?.catch(() => {});
				await owner.stop().catch(reportFailed);
				if (active.get(id) === owner) active.delete(id);
			}
		})();
		bestEffort(() => options.keepAlive?.(done));
	}
	/** The model of a job beside the tutor's. One with no key fails only when it is called, so the other job goes on. */
	const jobOf = (id: string, role: ModelRole, submissionId: string, signal?: AbortSignal) => options.resolveModel(id, undefined, role).then((config) => (
		{ complete: completeWith(config, options.trace && { store: options.trace, conversationId: id, submissionId, operation: 'skill_map' as const }, signal), model: config.modelId as string | undefined }),
	(error: unknown) => ({ complete: () => Promise.reject(error), model: undefined }));
	/** Has the grader mark the answer that a short turn replies to, and writes the mark to the chat before the tutor is asked. A reply that failed or that
	 * Cancel stops still stores no grade (judge). A retry or another server reads the mark that is there. With no mark, nobody knows whether the message was
	 * a try, so the turn fails (provider.ts shortOnly): a reply would tell the answer to
	 * a question that may still be open. The question stays, and a late mark counts for nothing. */
	async function markFirst(id: string, turn: Context): Promise<void> {
		const owner = active.get(id)!;
		const state = await readSnapshot(owner.storage);
		const sent = state.submissions.find((entry) => !entry.outcome);
		if (!sent || sent.mark || !isAnswer(sent.step) || saysDontKnow(sent.text) || onlyAsksToBeTold(sent.text) || !options.skillMap) return;
		const base = options.skillMap;
		const started = Date.now();
		const stopped = new AbortController();
		const made = (async () => {
			const grader = await jobOf(id, 'grader', sent.id, stopped.signal);
			const { store, learnerIds } = await learnerOfConversation(base, id, options.learnerIds);
			const snapshot = { ...state, submissions: state.submissions.map((entry) => entry === sent ? { ...entry, outcome: 'completed' as const } : entry) };
			const attempt = async () => {
				let mark: RoomMark = {};
				let reply: string | undefined;
				await markSubmission({ store, learnerIds, conversationId: id, snapshot, submissionId: sent.id, model: grader.model,
					complete: async (prompt, shape) => reply = await grader.complete(prompt, shape), onMark: (found) => { mark = { ...found, reply }; } });
				return mark;
			};
			const mark = await attempt().catch(attempt);
			if (!mark.result && !mark.dontKnow && !mark.skipped) throw new Error('The grader gave no mark that can be read.');
			return mark;
		})();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The answer got no mark in time.')), options.markMs ?? markMs); });
		const inTime = Promise.race([made, late]).catch((error: unknown) => {
			if (!stopped.signal.aborted) report('room_mark_failed', { conversationId: id, submissionId: sent.id });
			throw error;
		});
		const mark = await awaitWithContext(inTime, turn).catch((error: unknown) => { stopped.abort(); throw error; }).finally(() => clearTimeout(timer));
		await owner.root.submit({ type: 'write', entry: { kind: markKind, data: { ...mark, ms: Date.now() - started } } }, turn);
	}
	/** Best effort and off the turn's path: a map or grade call that fails here never fails the turn (only `markFirst`, before the reply, does). A call the provider
	 * fails is made once more. In a room, an earlier answer that has no grade yet is graded first,
	 * as after a function that stopped before its grade was stored (audit, 2026-12-15). */
	function judge(id: string, snapshot: Snapshot, submissionId: string, base: SkillMapStore) {
		// One learner for the whole grade, catch-up included, resolved once and only when a grade call is made.
		let learner: ReturnType<typeof learnerOfConversation> | undefined;
		const turn = snapshot.submissions.findIndex((entry) => entry.id === submissionId);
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
			const grader = await jobOf(id, 'grader', target);
			// An answer marked before its reply is stored from the words that made that mark, so the record is what the tutor was told.
			const { mark } = snapshot.submissions[at]!;
			if (mark?.reply !== undefined) grader.complete = async () => mark.reply!;
			if (mark) Object.assign(facts, { 'socratink.mark.told': mark.result ?? (mark.skipped ? 'skipped' : 'none'), 'socratink.mark.wait_ms': mark.ms });
			const { store, learnerIds } = await (learner ??= learnerOfConversation(base, id, options.learnerIds));
			const attempt = () => judgeSubmission({ store, learnerIds, roomLab: options.roomLab, recentChats: options.recentChats, ...grader,
				conversationId: id, snapshot, submissionId: target, catchUp, readChat, why: (found) => { Object.assign(facts, found); } });
			await attempt().catch(attempt).then((judged) => log(judged), (error: unknown) => log({ error: true }, error));
		};
		// The grades that may have been lost. A mark made before the reply asks the grader nothing, so all of those are tried. Of the answers to a
		// written question that have no mark, only the last few are, so a grader that stays down is not asked about a whole chat at every message.
		const before = snapshot.submissions.slice(0, turn).map((entry, at) => ({ ...entry, turn: at })).filter(({ outcome, step }) => outcome === 'completed' && step?.kind !== 'room-help');
		const marked = before.filter(({ mark }) => mark?.reply !== undefined);
		const unmarked = before.filter((entry, at) => entry.mark?.reply === undefined && (at === before.length - 1 || isAnswer(entry.step))).slice(-catchUpMost);
		const owed = [...marked, ...unmarked].sort((a, b) => a.turn - b.turn);
		const judging = (async () => { for (const entry of owed) await one(entry.id, entry.turn, true).catch(() => {}); })().then(() => one(submissionId, turn, false))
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
		async submit(id, text, selection, help, answer, shown, shownReading, page, goalLine) {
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
				// A stopped turn leaves the tutor's context, page and all, so its page goes again. A failed turn stays there: only
				// the page's name goes with the next message, which the chat shows in place of the failed one.
				const sentPage = page ? pageLead(page) : last?.page && last.outcome === 'aborted' ? last.page
					: last?.page && last.outcome === 'failed' ? { ...last.page, lead: '' } : undefined;
				const requestId = randomUUID();
				const choice = sentPage ? undefined : consentChoice(state, text);
				const tryOnceMore = choice === 'try-once-more';
				const cardHelp = help && resolveCardHelp(state, text, help);
				const cardAnswer = answer && resolveCardAnswer(state, text, answer);
				// The map as this conversation's learner has it now, resolved once for this send. Without it a first message
				// could be graded as a lesson answer when a check is due, so that is refused like a failed due lookup.
				const learnersMap = options.skillMap && await bounded(storeForConversation(options.skillMap, id, options.learnerIds));
				const skillMap = learnersMap?.ok ? learnersMap.value : undefined;
				// A written question or later check is on the learner's screen. Stored with no step, this message would leave it open,
				// and the next one would be graded against it (#658). So a map that could not be read refuses the message.
				const writtenOpen = options.curatedMaps === true && (openDueCheck(state) ?? openFixedQuestion(state)) !== undefined;
				if (learnersMap && !learnersMap.ok && (state.submissions.length === 0 || writtenOpen)) throw new DueLookupError();
				// A visit starts on a written step even if its first reply failed. A page goal starts only when a reply completed.
				const first = state.submissions[0];
				const opener = first?.step ? first : state.submissions.find(({ outcome }) => outcome === 'completed');
				const goesOnShort = options.roomTutor === true && (opener?.short === true || askedExplain(state));
				const inRoom = state.submissions.length > 0 && skillMap && options.curatedMaps === true
					? await bounded(roomNextStep(skillMap, id, state, { text, cardHelp, tryOnceMore, short: goesOnShort, seeIt: choice === 'see-it' })) : undefined;
				if (inRoom && !inRoom.ok && writtenOpen) throw new DueLookupError();
				// The answer to a question of the learner's own that came back. One that failed or was stopped leaves the question on their screen.
				const again = options.askedAgain && againId(id) && state.submissions.every(({ outcome }) => outcome !== 'completed') ? await bounded(options.askedAgain(id)) : undefined;
				if (again && !again.ok) throw new DueLookupError();
				// Taken back in another tab, so nothing asks it now.
				if (again && !again.value) throw new OpeningChangedError('You took this question back in another tab, so it is not asked here. Nothing was sent.');
				if (again?.value && shown !== undefined && sameWords(shown) !== sameWords(again.value.question)) throw new OpeningChangedError();
				const step: Step | undefined = again?.value ? { kind: 'asked-again', ...again.value } : state.submissions.length === 0 && skillMap
					? await openingStep(skillMap, id, text, options.curatedMaps === true, shown, shownReading)
					// No written question is open and the map could not be read. The chat goes on, and a room that ended is still ended:
					// stored with no step, a message after it was graded, where the page had said that replies there are not.
					: (inRoom?.ok ? inRoom.value : options.curatedMaps === true ? stepWithoutMap(state, { text, tryOnceMore, seeIt: choice === 'see-it' }) : undefined)
						?? await recheckStep(options.pageRooms === true ? skillMap : undefined, id, state, { text, cardHelp, tryOnceMore });
				const line = options.pageRooms === true && !step ? keptGoalLine({ pageText: page?.text, goalLine, text, last,
					begun: state.submissions.some(({ outcome }) => outcome === 'completed') }) : undefined;
				// A goal in the learner's own words: its page line is looked for before the message is stored, and both are stored in one
				// write. So a message never gains or changes its key later, and a send lost before that write leaves neither.
				const typed = options.pageRooms === true && options.curatedMaps === true && !step && !line && !help && !answer && goalLine === undefined
					? typedGoal(state, text, page && sentPage?.lead, options.writtenKeys === true && options.roomTutor === true) : undefined;
				const found = typed && skillMap && await findGoalLine(typed, { id, store: skillMap, capMs: options.pickMs ?? pickMs, closing: closing.signal,
					// A written key rests on what the model knows, so it comes from the room tutor's model.
					model: async (signal) => completeWith(await options.resolveModel(id, selection, ...typed.pageText === undefined ? ['room' as const] : []), options.trace && { store: options.trace, conversationId: id, operation: 'goal_pick' }, signal) });
				const keyLine = line ?? found?.line;
				// Words sent again after a stopped or failed reply carry their key on, and what kind it is.
				const wrote = keyLine !== undefined && (line !== undefined ? last?.written === true && !page : typed?.pageText === undefined);
				// Only the world the tutor draws examples from: a failed read leaves it out of this message.
				const use = skillMap ? await bounded(mapUseFor(skillMap, id)) : undefined;
				// A room of the learner's own map starts from what came before it. A stopped message leaves the tutor's context, so the next one
				// carries it again. Never into a check from memory: neither a visit that opened as one nor a study visit that came due.
				const fresh = !step && state.submissions.every((entry) => entry.outcome === 'aborted' && !entry.step);
				const told = fresh && skillMap ? await bounded(opensOnEarlierWork(skillMap, id)) : undefined;
				if (told && !told.ok) report('room_handover_failed', { conversationId: id });
				const opensRoom = state.submissions.length === 0 && options.roomTutor && skillMap ? await bounded(opensWrittenRoom(skillMap, id, step)) : undefined;
				if (opensRoom && !opensRoom.ok) report('room_tutor_lookup_failed', { conversationId: id });
				const opensShort = options.roomTutor === true && options.shortOpening === true && step === undefined && keyLine !== undefined;
				// Before the explain question, protect full answers just as in ordinary chat. Try once more uses the guarded
				// question request in extension.ts, which excludes the hidden answer and retries an invalid question.
				const opening = goesOnShort && beforeExplain(state);
				const short = opensShort || (opening ? !tryOnceMore : step !== undefined && (goesOnShort || (opensRoom?.ok === true && opensRoom.value)));
				const consent = (!short || opening) && keepsRevealBack(step);
				const input = { type: 'input', content: `${sentPage?.lead ?? ''}${text}`, whenBusy: 'reject', requestId,
										entry: { kind: inputKind, data: { requestId, ...(short ? { short: true as const } : {}), ...(consent ? { revealConsent: true as const } : {}),
						...(cardHelp ? { cardHelp } : {}), ...(cardAnswer ? { cardAnswer } : {}), ...(step ? { step } : {}), ...(use?.ok && use.value ? { use: use.value } : {}),
						...(told?.ok && told.value ? { handover: true as const } : {}),
						...(sentPage ? { page: { id: sentPage.id, name: sentPage.name, length: sentPage.lead.length } } : {}), ...(keyLine ? { goalLine: keyLine } : {}), ...(found ? { pick: true as const } : {}), ...(wrote ? { written: true as const } : {}),
						...(tryOnceMore ? { tryOnceMore: true } : {}), ...(selection ? { selection } : {}) } } } as const;
				const previous = state.submissions.at(-1);
				const canceled = previous?.outcome === 'aborted';
				const lastTurn = previous && !canceled && !previous.tryOnceMore ? await lastTurnEntries(owner.root) : [];
				// A round the learner never saw, because it only asked a question again, leaves the tutor's history too: the tutor then
				// reads the question the learner answered (audit, 2026-12-15).
				const hidden = hiddenQuestionRounds(lastTurn);
				const edits: ContextEdit[] = canceled ? await canceledTurnEdits(owner.root)
					: previous?.tryOnceMore ? await rejectedTryOnceMoreEdits(owner.root, previous, context)
						: [...hidden.map((target) => ({ action: 'omit' as const, target })), ...tutorNoteEdits(lastTurn, hidden)];
				const submissionId = edits.length ? await owner.root.commit(async (tx) => {
					const submitted = await owner.root.submit(tx, input);
					await tx.appendEntry(owner.root.id, { kind: canceled ? 'socratink.canceled-turn-context' : previous?.tryOnceMore ? 'socratink.try-once-more-context' : 'socratink.hidden-round-context', edits });
					return submitted;
				}, context) : (await owner.root.submit(input, context)).id;
				run(id, owner, submissionId);
				const picked = found?.picked;
				if (picked) bestEffort(() => options.logPick?.({ conversationId: id, submissionId: String(submissionId), ...picked }));
				if (repeated) report('repeated_send', { conversationId: id, submissionId: last.id });
				// The tutor asked twice in one reply and the learner saw one question: count it, as it breaks one-question.
				if (previous && hidden.length) report('question_round_hidden', { conversationId: id, submissionId: previous.id });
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
		peek: (id) => snapshot(id),
		readChat,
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
			closing.abort();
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

async function openOwner(id: string, storage: OwnedStorage, options: EngineOptions, reportRetry: () => void, earlierWork: () => Promise<string | undefined>,
	markFirst: (turn: Context) => Promise<void>): Promise<Owner> {
	let root: Conversation;
	let modelId: string | undefined;
	let tokens: TurnTokens | undefined;
	let submissionId: string | undefined;
	const models = conversationModels(options, id, async (): Promise<Pick<InputData, 'selection' | 'short'> | undefined> => {
		let cursor: Cursor | undefined;
		do {
			const page = await root.entries({ order: 'descending' }, 100, cursor, context);
			const input = page.items.find((entry) => entry.kind === inputKind);
			if (input) return input.data as InputData;
			cursor = page.next;
		} while (cursor);
		return undefined;
	}, (config) => { modelId = config.modelId; }, (used) => {
		tokens = { input: (tokens?.input ?? 0) + used.input, output: (tokens?.output ?? 0) + used.output,
			cacheRead: (tokens?.cacheRead ?? 0) + used.cacheRead, cacheWrite: (tokens?.cacheWrite ?? 0) + used.cacheWrite,
			reasoning: (tokens?.reasoning ?? 0) + used.reasoning };
	}, () => submissionId);
	const registry = productRegistry(() => readSnapshot(storage, { showEmptyHintNotice: false }), earlierWork, markFirst);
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
export const pickMs = 5_000;
/** The median mark took 0.8 s, and the slowest of 45 over 4 s (experiments/2026-12-16-grade-first.md). A miss costs the learner a second send, so it waits well past that. */
export const markMs = 15_000;
const catchUpMost = 5;
const sameWords = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** A missing due decision is not a decision that nothing is due. Do not admit a request
 * that could be graded as a lesson answer. Keep the optional study lookup best effort. */
async function openingStep(store: SkillMapStore, id: string, text: string, curated: boolean, shown?: string, shownReading?: string): Promise<Step | undefined> {
	let checked = false;
	let unseen = false;
	const read = await bounded((async () => {
		const due = await dueCheckStep(store, id);
		// A library room's visit that opened as study, before the room had a check to come, may be on a screen that showed no
		// question. Left open until the check came due, its first message answers nothing the screen asked.
		unseen = shown === undefined && writtenDue(due) !== undefined && await store.linkMode(id, [userIdFromConversationId(id)!]) === 'study';
		checked = true;
		return due ? dueAnswerOrHelp(due, { text }) : curated ? await roomOpeningStep(store, id, { text }, shownReading) : undefined;
	})());
	if (!checked) throw new DueLookupError();
	if (unseen) throw new OpeningChangedError();
	// The schedule was read. A room opening that could not be read after it is refused below, when the screen showed a question.
	const step = read.ok ? read.value : undefined;
	// The screen and this request each read the schedule. When the check was answered elsewhere in between, or came
	// due, the learner wrote to another question than the one that would be graded: admit nothing (PRODUCT.md, one question).
	const asks = shownQuestion(step);
	// The screen showed a question and none can be read now: the answer could be graded against anything.
	if (shown !== undefined && asks === undefined) throw new DueLookupError();
	if (shown !== undefined && sameWords(shown) !== sameWords(asks!)) throw new OpeningChangedError();
	return step;
}

/** A re-check that is due. None comes before the explain question of the learner's own page goal: a learner who does not know
 * yet is taught there, not tested. A visit to another room keeps its re-checks, and so does a chat whose link cannot be read.
 * `store` is given only with page rooms on. */
async function recheckStep(store: SkillMapStore | undefined, id: string, state: Snapshot, input: StepInput): Promise<Step | undefined> {
	const step = nextStep(state, input);
	if (!step || !store || !beforeExplain(state)) return step;
	const room = await bounded(store.linkedRoom(id, [userIdFromConversationId(id)!]));
	return room.ok && !room.value ? undefined : step;
}

/** What a bounded read came to. Finding nothing is an answer; a read that failed or was too slow is not. */
type BoundedRead<T> = { ok: true; value: T } | { ok: false };

/** A map read while the conversation is claimed. A slow or failed read says so, and the caller decides what the turn does without it. */
async function bounded<T>(read: Promise<T>): Promise<BoundedRead<T>> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<BoundedRead<T>>((resolve) => { timer = setTimeout(() => resolve({ ok: false }), openingStepMs); });
	const settled = read.then((value): BoundedRead<T> => ({ ok: true, value }), (): BoundedRead<T> => ({ ok: false }));
	try { return await Promise.race([settled, late]); } finally { clearTimeout(timer); }
}

/** The last turn, from the learner's message on. */
async function lastTurnEntries(root: Conversation): Promise<EntryRecord[]> {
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
	return turn;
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
