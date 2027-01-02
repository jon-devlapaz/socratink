import type { AssistantMessage, Context } from '@earendil-works/pi-ai';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, curatedForMap, isCurated } from '../learning/curated-maps.ts';
import { againId } from '../learning/ask-again.ts';
import { gradeAnswer, isNonAnswer, type Complete } from '../learning/skill-map-grader.ts';
import { learnerVisibleText } from '../learning/learner-text.ts';
import { goalMessage } from '../learning/page-room.ts';
import { pageRoomOf, recordCheck, spacedClearMs, type Check, type RoomReveal, type SkillMap } from '../learning/skill-map.ts';
import { sawHelp, teachingWordsIn } from '../learning/seen-help.ts';
import { asksForAnswer, namesHint } from '../learning/mark-reveal.ts';
import { parseQuestionnaireDefinition, questionnaireAnswerPrefix, type QuestionnaireDefinition } from '../questionnaire.ts';
import type { ModelConfig, ProductMessage, Snapshot } from './durable/contract.ts';
import { operatorComplete } from './durable/provider.ts';
import { startCall, type CallScope } from './trace-calls.ts';
import { helpIn, laterCheckRoom, returnedHelp, revealed, roomHelp, type HelpSources } from './room-help.ts';
import { findOpening } from './room-start.ts';
import { bareRequest, gaveUp, givesUp, onlyAsksToBeTold } from '../learning/give-up.ts';
import type { RoomMark } from '../learning/short-tutor.ts';
import { noAttempt, typedRoom } from '../learning/step.ts';
import { libraryAt, mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** After a learner turn completes, keeps the conversation's skill map in step with the tutor
 * (#290 slice 3), beside the tutor and never inside it: the tutor's prompt and tools are unchanged.
 * - No map is made here, and none from a chat: the learner picks a library map or a goal from their own page (Jon, 2026-12-29:
 *   nothing the learner did not agree to). A map drawn from a chat before that keeps working.
 * - In a chat that has a map, each answer is graded against the tutor message it answers. A message code finds is no
 *   answer (isNonAnswer: steering, a Hint press, a bare "ok thanks", a short request) skips the model call,
 *   and so does a press of See it or Try once more on the card that withholds a full answer.
 * - A conversation started from a room of an earlier map (saved maps, slice B) grades against that
 *   map from its first answer and never draws one; its checks stay under its own conversation. A room
 *   begun from a curated map grades even its first message, against the opening code showed.
 * - A chat that works toward a goal from the learner's own page (page-room.ts) draws no map here and grades one answer,
 *   the one to the explain question code showed. It counts as helped: the replies before it talked the goal through.
 *   So does the room's first answer in a visit from Home, when that chat stored none.
 *   Giving that question up (gaveUp), or the question of a numbered later check, is stored wrong when the grader skips it, so its
 *   next check from memory still comes. A later check given up counts as helped only when they asked to be told, or had help before.
 * Learner text goes only to the conversation's own model. */

/** `waiting`: this chat has no map, so there is no room to grade the answer in. */
export type Judged = { map?: 'waiting'; grade?: 'recorded' | 'skipped' | 'failed' | 'already' | 'practice';
	/** Why a grade failed: the grader's own problem lines (fixed words and room ids, not the learner's answer) (run 50391126918: 20 of 30 answers
	 * to one question stored no grade, and no log said why). */
	problems?: string[] };

/** Why the judge did what it did, for the turn's trace and never for the app log: what help code saw in the
 * question before a graded answer (the facts behind a check's `seenHelp`), and the problems of a grade that was rejected twice. */
export type JudgeFacts = Record<`socratink.${string}`, unknown>;

type JudgeOptions = HelpSources & { complete: Complete; conversationId: string;
	snapshot: Snapshot; submissionId: string; now?: Date; model?: string;
	why?: (facts: JudgeFacts) => void;
	/** Grade an earlier answer that has no grade yet. Only in a room on a saved map, where every answer is graded and no map is drawn. */
	catchUp?: boolean;
	/** Reads another chat of this learner's map, so help there reaches an answer here. Without it, only this chat is read. */
	readChat?: (conversationId: string) => Promise<Snapshot>;
	/** Only marks the answer: says what the grader made of it and stores nothing. */
	onMark?: (mark: RoomMark) => void;
	/** How long to wait for the previous answer's grade when it decides this answer's help (tests shorten it). */
	gradeWaitMs?: number };

/** When the learner sent the message. Credit goes by this and never by when a grade was stored: help counts for an answer only when the
 * message that got it was sent first, so a late grade changes nothing. */
const sentAt = ({ snapshot, submissionId, now = new Date() }: Pick<JudgeOptions, 'snapshot' | 'submissionId' | 'now'>): Date => {
	const at = snapshot.submissions.find((entry) => entry.id === submissionId)?.at;
	return at === undefined ? now : new Date(at);
};

/** Has the grader mark an answer before the reply to it, and stores nothing. The help it was given is worked out when it is stored, so no earlier grade is waited for. */
export async function markSubmission(options: JudgeOptions & Required<Pick<JudgeOptions, 'onMark'>>): Promise<void> {
	await judgeSubmission({ ...options, gradeWaitMs: 0 });
}

export async function judgeSubmission(options: JudgeOptions): Promise<Judged> {
	const { store, complete, conversationId, snapshot, submissionId, model } = options;
	// A question that came back is practice, whatever else is stored for its chat (ask-again.ts).
	if (againId(conversationId)) return {};
	const now = sentAt(options);
	const owner = userIdFromConversationId(conversationId);
	const index = snapshot.submissions.findIndex((entry) => entry.id === submissionId);
	const submission = snapshot.submissions[index];
	if (!owner || submission?.outcome !== 'completed') return {};
	// A due check stored before the room showed its question starts with a request, not an answer. A later check with a
	// written question can also be answered after help turns that left it open (step.ts openDueCheck): the step
	// still carries the room, the question, its key and which later check this is.
	const dueAsked = submission.step?.kind === 'due-check' ? submission.step : undefined;
	if (dueAsked && !dueAsked.question) return { grade: 'skipped' };
	const replyTo = (id: string) => snapshot.messages.findLast((message) => message.role === 'assistant' && message.submissionId === id);
	// The finished reply is read as ever. Where a note that was cut took its opening paragraph, the next one is not taken for the
	// feedback, so teaching in it counts too. This can only add help (Astra's reads of PR 725).
	type Entry = Snapshot['submissions'][number];
	const helpTexts = (entry: Entry, text: string, afterRight: boolean) => [{ text, afterRight },
		...(entry.openedOnNote ? [{ text: learnerVisibleText(text) }] : [])];
	const helpedBy = (entry: Entry, text: string, afterRight: boolean) => helpTexts(entry, text, afterRight).some((read) => sawHelp({ ...read, revealed: false }));
	// A conversation started from a room of an earlier map works on that map: it draws none of its own.
	const home = await store.mapHome(conversationId, [owner]);
	const linked = home !== conversationId;
	// A typed topic's chat walks its first room with no link: its room steps are judged as a room's.
	const typed = linked ? undefined : typedRoom(snapshot);
	// The chat of a goal from the learner's own page: one written question, and every reply before it is about that goal.
	const sitting = !linked && goalMessage(snapshot) !== undefined;
	if (options.catchUp && !linked && !(typed && submission.step?.kind === 'room-next')) return {};
	const previousMap = await store.latestMap(home, mapOwners(owner, home));
	// Practice never changes the schedule, the level or the credit (Jon, 2026-12-18). The visit's mode was stored when
	// it opened, so a late grade or a catch-up pass decides the same. The tutor's reply is the feedback; no grade call
	// is made and no check is stored. The reply is help for the room's next check, as after a room ended.
	// The reply is help for the room's next check (room-help.ts).
	const practice = linked && await store.linkMode(conversationId, [owner]) === 'practice';
	if (practice && !options.onMark) return { grade: 'practice' };
	// A page room has one written question. Outside its later check, a visit is graded only on the answer to that question while
	// the room has no stored answer (room-start.ts pageOpening): any other message there answers the tutor's own, which has no key.
	// The page's own chat asks the same question, so an answer there stores nothing once a visit's answer is stored.
	const kind = submission.step?.kind;
	const firstAnswer = linked && previousMap !== undefined && pageRoomOf(previousMap) !== undefined && !dueAsked;
	if (firstAnswer && kind !== 'room-start' && kind !== 'room-next') return { grade: 'skipped' };
	// The store decides again when it writes, for two answers graded at the same time.
	const onlyFirst = (firstAnswer && !practice) || (sitting && kind === 'room-next');
	if (onlyFirst && !options.onMark && (await store.mapChecks(home, mapOwners(owner, home)))
		.some((check) => check.submissionId !== (linked ? `${conversationId}/${submissionId}` : submissionId))) return { grade: 'skipped' };
	// A message after the room ended (room-over) answers no question. The reply to it is help for the room's next
	// checks (room-help.ts).
	if (submission.step?.kind === 'room-over') return { grade: 'skipped' };
	// Only the answer to the explain question is graded in such a chat, and no text map of the tutor's draws one.
	if (sitting && submission.step?.kind !== 'room-next') return { grade: 'skipped' };
	const checks = await store.mapChecks(home, mapOwners(owner, home));
	if (!previousMap) return { map: 'waiting' };
	const previous = snapshot.submissions[index - 1];
	const replied = previous && replyTo(previous.id);
	// A room begun from a curated map opens on a question code showed (room-start.ts), so its first
	// message is an answer too. The room's lesson or assigned reading above that question is help (PEDAGOGY.md rule 5).
	// Turns between the written question and this answer that left it open. Help turns (room-help: a hint, a side
	// question, a bare "ok"): code knows them, so the help flag does not rest on the tutor marking its hint; one that
	// failed showed nothing and does not count. And room replies that failed or that Cancel stopped: they asked nothing,
	// but words that such a reply had already shown may have been help.
	let helpTurns = 0;
	let lost = 0;
	let partial = false;
	let asked = index - 1;
	for (; asked >= 0; asked -= 1) {
		const earlier = snapshot.submissions[asked]!;
		const done = earlier.outcome === 'completed';
		// A help turn that was stopped or failed after it had shown words was still help, and the question stayed open.
		if (earlier.step?.kind === 'room-help') {
			if (done) helpTurns += 1;
			else { lost += 1; partial ||= Boolean(replyTo(earlier.id)?.text.trim()); }
		}
		else if (!done && (earlier.step?.kind === 'room-start' || earlier.step?.kind === 'room-next' || earlier.step?.kind === 'due-check')) {
			lost += 1;
			partial ||= Boolean(replyTo(earlier.id)?.text.trim());
		} else break;
	}
	// When nothing but such turns came before it, this is still the answer to the room's opening question.
	const afterHelpOnly = index > 0 && asked < 0;
	// A typed-topic map's rooms open on written questions only since PR 619: a message stored with no step there was
	// sent before, so no written question was on the screen.
	const shownOpening = submission.step !== undefined || curatedAtHome(home) !== undefined;
	const stored = ((!replied && index === 0) || afterHelpOnly) && linked && !dueAsked && shownOpening ? await shownOpeningOf(store, conversationId, home, snapshot) : undefined;
	if (stored === null) return { grade: 'skipped' };
	const opening = stored;
	// A due room opened on the question Home showed, with nothing above it: the first message is the unaided answer.
	// A curated room asked a written question held back for this day (due-check.ts): its own key ideas are the key.
	// Any other room asked its goal as a question (checkQuestion), so the goal is the key.
	const due = dueAsked?.question ? { question: dueAsked.question, target: { roomId: dueAsked.roomId, keyIdeas: dueAsked.keyIdeas ?? (dueAsked.canDo ? [dueAsked.canDo] : []) } } : undefined;
	const aboveQuestion = opening?.reading ? `Assigned reading: ${opening.reading.title}, ${opening.reading.section}.` : opening?.lesson;
	const own = await store.checks(conversationId, [owner]);
	// A plain confirmation of the answer before is not help; whether it was right is that answer's stored grade.
	const marked = replied !== undefined && revealed(replied);
	let afterRight = previous !== undefined && own.some((check) => check.submissionId === previous.id && check.kind !== 'placement' && check.result === 'correct');
	// An answer that follows a help turn is never the learner's own work, whatever that help was (unsure counts as helped).
	const openingAsked = opening && { text: aboveQuestion ? `${aboveQuestion}\n\n${opening.question}` : opening.question,
		seenHelp: helpTurns > 0 || partial || opening.move !== 'ask' || opening.reading !== undefined };
	// After such turns later in the room, the question is the written one that stayed open, not the words of the last
	// reply. With no help turn between, the help is what the reply that showed the question held.
	const asker = snapshot.submissions[asked];
	const askerReply = asker && replyTo(asker.id);
	const askerHelped = () => !askerReply || revealed(askerReply) || helpedBy(asker, askerReply.text,
		own.some((check) => check.submissionId === asker.id && check.kind !== 'placement' && check.result === 'correct'));
	// A typed topic's chat that sent its topic again: every message before the opening that asked this
	// question carried the start too, and its reply failed or was stopped. The learner read what such a reply showed while it
	// ran. A hint marked there, or an explanation at length, is help for the answer to the question (Astra's audit of PR 707:
	// the right answer after a hint and Stop was stored as the learner's own work).
	const lostOpeningHelped = asker?.step?.kind === 'curated-start' && snapshot.submissions.slice(0, asked).some((lost) => sawHelp(helpIn(replyTo(lost.id))));
	const stayedOpen = (helpTurns > 0 || lost > 0) && submission.step?.kind === 'room-next'
		? { text: submission.step.open.question, seenHelp: sitting || helpTurns > 0 || partial || lostOpeningHelped || askerHelped() } : undefined;
	// The due question is the one the screen showed, whatever a help reply said since. An answer after a help turn, or
	// after a stopped reply that had already shown words, is never the learner's own work.
	const dueHelped = due !== undefined && (helpTurns > 0 || partial);
	// A typed topic whose opening failed has no written question on the screen, so no room-help step. There the learner's own words say
	// that the reply before was a hint, also when the tutor did not mark it, and also past a bare "ok" (Astra's late read of PR 707).
	// Nowhere else: "Quiz me on recursion without hints" opened a room and was no help (Astra's seventh read of PR 718).
	const start = snapshot.submissions[0];
	const openingLost = start?.step?.kind === 'curated-start' && start.outcome !== 'completed' && !submission.step;
	const wantsHint = (earlier: Snapshot['submissions'][number]) => earlier.cardHelp?.kind === 'hint' || namesHint(earlier.text);
	const lastSaid = snapshot.submissions.slice(0, index).findLast((earlier) => wantsHint(earlier) || !isNonAnswer(earlier.text));
	const hinted = openingLost && lastSaid !== undefined && !lastSaid.step && wantsHint(lastSaid) && Boolean(replyTo(lastSaid.id)?.text.trim());
	const fromReply = !due && !(afterHelpOnly && openingAsked) && !stayedOpen && replied !== undefined;
	let question = due ? { text: due.question, seenHelp: dueHelped }
		: afterHelpOnly && openingAsked ? openingAsked
		: stayedOpen ?? (replied ? { text: questionOf(replied), seenHelp: sitting || lostOpeningHelped || hinted || marked || helpedBy(previous!, replied.text, afterRight) }
		: openingAsked);
	if (!question) return {};
	// The answer showed before its See it card (late-mark.ts), so what follows may be a copy, also past any press of Try once more
	// and past a message that answers nothing ("ok"), but not one that asks for another question.
	const staysOn = (text: string) => isNonAnswer(text) && !/\b(?:next|skip|move on)\b/iu.test(text);
	let carded = index - 1;
	while (carded > 0 && !snapshot.submissions[carded]!.readBeforeCard
		&& (snapshot.submissions[carded]!.tryOnceMore || staysOn(snapshot.submissions[carded]!.text))) carded -= 1;
	const readAnswer = snapshot.submissions[carded]?.readBeforeCard === true;
	if (readAnswer) question = { ...question, seenHelp: true };
	// The first answer to a page room is always stored with help (PEDAGOGY.md rule 5), whatever turns came before it.
	if (firstAnswer) question = { ...question, seenHelp: true };
	// A written question of the room that the last reply asked word for word (room-next) has its own key.
	const writtenRoom = (replied || stayedOpen) && submission.step?.kind === 'room-next' ? await store.linkedRoom(conversationId, [owner]) ?? typedRoom(snapshot) : undefined;
	const written = writtenRoom && submission.step?.kind === 'room-next' ? { roomId: writtenRoom, keyIdeas: submission.step.open.keyIdeas } : undefined;
	// A message that left a written question open (room-help: a hint, a side question, a bare "ok") answered nothing.
	if (submission.step?.kind === 'room-help') return { grade: 'skipped' };
	// A message that opens a typed topic's room answers nothing either, whatever a stopped opening before it had shown.
	if (submission.step?.kind === 'curated-start') return { grade: 'skipped' };
	// A press of See it or Try once more chooses how to go on: it answers no question on the subject, and code knows it.
	if (replied && submission.text.startsWith(questionnaireAnswerPrefix) && asksConsent(replied)) return { grade: 'skipped' };
	if (own.some((check) => check.submissionId === submissionId && check.kind !== 'placement')) return { grade: 'already' };
	// Each answer is graded in its own pass, so the right answer before may not have stored its grade yet: a learner who
	// answered within seconds of a confirmation had it counted as a correction (prod swarm, 2026-12-19). When that grade
	// alone decides whether the reply was help, and the answer before could be graded, wait for it.
	// A message code knows is no answer (a hint press, "can you explain?") is never graded, so nothing is waited for. Nor is
	// a first try in a page goal's chat.
	let waitedMs: number | undefined;
	if (fromReply && !sitting && !firstAnswer && !marked && !hinted && !readAnswer && !afterRight && previous?.outcome === 'completed' && previous.step?.kind !== 'room-help'
		&& previous.step?.kind !== 'room-over' && !isNonAnswer(previous.text, { askedHint: previous.cardHelp?.kind === 'hint' })
		&& helpedBy(previous, replied!.text, false) && !helpedBy(previous, replied!.text, true)) {
		const started = Date.now();
		const waited = await previousGrade(store, conversationId, owner, previous.id, options.gradeWaitMs ?? gradeWaitMs);
		waitedMs = Date.now() - started;
		if (waited.checks.some((check) => check.submissionId === submissionId && check.kind !== 'placement')) return { grade: 'already' };
		if (waited.right) { afterRight = true; question = { text: question.text, seenHelp: false }; }
	}
	// A check stores seenHelp itself; these are its inputs: a marked reveal, or 60 statement words (seen-help.ts).
	options.why?.({ 'socratink.help.marked': marked,
		'socratink.help.statement_words': replied ? Math.max(...helpTexts(previous!, replied.text, afterRight).map(teachingWordsIn)) : 0, 'socratink.help.after_right': afterRight,
		...(sitting ? { 'socratink.help.page_sitting': true } : {}),
		...(lostOpeningHelped ? { 'socratink.help.lost_opening': true } : {}),
		...(hinted ? { 'socratink.help.hint_asked': true } : {}),
		...(readAnswer ? { 'socratink.help.read_before_card': true } : {}),
		...(waitedMs === undefined ? {} : { 'socratink.help.waited_ms': waitedMs }) });
	// A room of a library map grades an answer in that room. With no written key, the grader chose among every room of the
	// map, and "You are here" follows this conversation's latest answer (dogfood swarm, 2026-12-17: it jumped to the goal
	// room), so the room's own goal is the key, as for a room with no written questions.
	const roomOfLink = linked && isCurated(previousMap) ? await store.linkedRoom(conversationId, [owner]) : undefined;
	const linkedGoal = roomOfLink ? previousMap.rooms.find((room) => room.id === roomOfLink) : undefined;
	const target = due?.target ?? (opening && { roomId: opening.roomId, keyIdeas: opening.keyIdeas }) ?? written
		?? (linkedGoal && { roomId: linkedGoal.id, keyIdeas: [linkedGoal.canDo] });
	// The answer after the tutor pointed to a gap in the same written question: that pointer is help on this room.
	const repaired = submission.step?.kind === 'room-next' && submission.step.repair === 'used';
	const firstRoom = firstAnswer ? (opening ?? written)?.roomId : undefined;
	// Every reply of the short tutor is on its own room's written question, so its help is about that room.
	const helpRoom = due?.target.roomId ?? (firstRoom ?? (afterHelpOnly ? opening?.roomId : stayedOpen || sitting || repaired || submission.short ? written?.roomId : undefined));
	// A written question of a curated room: the stored answer says which one it was, so practice can ask a missed one again.
	// A typed topic's chat opened on its map's first written question: the next message answers it.
	const typedStart = previous?.step?.kind === 'curated-start' ? previous.step.question : undefined;
	const askedWords = due ? due.question : opening ? opening.question : written && submission.step?.kind === 'room-next' ? submission.step.open.question : typedStart;
	const withItem = (check: Check): Check => {
		const item = askedWords === undefined ? -1 : (curatedAtHome(home) ?? curatedForMap(previousMap))?.checks.get(check.roomId)?.findIndex((entry) => entry.prompt === askedWords) ?? -1;
		return item < 0 ? check : { ...check, item };
	};
	/** In a chat that opened on a later check every reply but this answer's own is help. Any other chat's own replies are read in its transcript above. */
	const taughtIn = async (roomId: string) => {
		const check = await laterCheckRoom({ store, conversationId, snapshot });
		if (!check && drafted(previousMap)) return taughtInOtherChat(options, home, owner, roomId, now.getTime());
		const read = async () => (await roomHelp(options, check ?? { map: previousMap, home, roomId }, now,
			(chat, message) => chat === conversationId && (!check || message === submissionId))).length > 0;
		// Unsure counts as helped, and the grade is kept.
		return read().catch(read).catch(() => true);
	};
	// A page goal is marked against its own question alone. The reply that asked it may teach first, and code has already counted that as help.
	const marking = target && pageRoomOf(previousMap, target.roomId) ? askedWords ?? question.text : question.text;
	const later = dueAsked?.later === undefined ? {} : { later: dueAsked.later };
	const graded = await gradeAnswer(complete, { map: previousMap, checks, reveals: revealsBefore(snapshot, index, replyTo),
		question: marking, answer: submission.text, dontKnow: submission.cardHelp?.kind === 'unknown', askedHint: submission.cardHelp?.kind === 'hint',
		submissionId, callId: `grade-${submissionId}`, turn: index, at: now.toISOString(), ...(model ? { model } : {}),
		target, seenHelp: question.seenHelp,
		// Help on a written question that code showed and kept open is help on that question's room.
		...((helpTurns > 0 || sitting || firstAnswer || repaired || submission.short) && helpRoom ? { helpRoom } : {}),
		...later });
	// The short tutor calls no message wrong that made no try, so its record doesn't either.
	const gave = submission.short ? givesUp(submission.text) : gaveUp(submission.text, noAttempt({ text: submission.text }));
	if (submission.short && gave && graded.ok && !('skipped' in graded) && graded.check.result === 'wrong') {
		const { misconception: _misconception, ...check } = graded.check;
		graded.check = { ...check, dontKnow: true };
	}
	// How sure the learner said they were rides on the check as their own word. "I don't know" claims nothing, so it keeps none.
	if (submission.confidence && graded.ok && !('skipped' in graded) && !graded.check.dontKnow) graded.check = { ...graded.check, confidence: submission.confidence };
	if (options.onMark) {
		if (graded.ok) options.onMark('skipped' in graded ? gave ? { dontKnow: true } : { skipped: true }
			: { result: graded.check.result, ...(graded.check.dontKnow ? { dontKnow: true } : {}) });
		return {};
	}
	if (!graded.ok) {
		options.why?.({ 'socratink.grade.problems': graded.problems });
		return { grade: 'failed', problems: graded.problems };
	}
	if ('skipped' in graded) {
		// A drafted room's check has no number, so two chats could each store a give-up: it stores none.
		const explained = (dueAsked?.later === undefined ? undefined : dueAsked.roomId) ?? firstRoom ?? (sitting && submission.step?.kind === 'room-next' ? written?.roomId : undefined);
		if (!explained || !gave) return { grade: 'skipped' };
		// No model read this message (attempts 0). It gives a later check up only when it is nothing but the request to be told.
		if (due && graded.attempts === 0 && !onlyAsksToBeTold(submission.text)) return { grade: 'skipped' };
		// Day one of a page goal is always with help. A later check is helped only by what they asked for here or saw before it.
		const helped = !due || asksForAnswer(submission.text) || bareRequest.test(submission.text) || dueHelped || await taughtIn(explained);
		const given = recordCheck({ roomId: explained, kind: 'explain', unprompted: false, aided: helped, result: 'wrong', response: 'free', dontKnow: true },
			{ map: previousMap, checks, reveals: revealsBefore(snapshot, index, replyTo), submissionId, callId: `grade-${submissionId}`, turn: index, at: now.toISOString(), seenHelp: helped, ...later });
		if (!given.ok) return { grade: 'failed', problems: given.problems };
		if (!await store.recordCheck(conversationId, withItem(given.value), undefined, onlyFirst)) return { grade: 'skipped' };
		options.why?.({ 'socratink.grade.gave_up': true });
		return { grade: 'recorded' };
	}
	// Code supplied the lesson or reading. Unlike a long tutor reply, it is definite help. So is the pointer before a repair,
	// however many turns came between it and the answer.
	const check = withItem(graded.check);
	const taught = await taughtIn(check.roomId);
	const kept = await store.recordCheck(conversationId, taught || dueHelped || repaired ? { ...check, aided: true, seenHelp: true, unprompted: false }
		: aboveQuestion ? { ...check, aided: true, helpFrom: opening?.reading ? 'reading' : 'lesson' } : check, undefined, onlyFirst);
	// One result for each later check: when the same check was answered in another conversation of this map while
	// this one was open or its grade was on its way, this answer is practice and the store keeps nothing. So with a page
	// room's first answer.
	if (!kept && (check.later !== undefined || onlyFirst)) return { grade: 'skipped' };
	return { grade: 'recorded' };
}

/** A map the model drew from the learner's own question: its rooms have no written questions, and note no help (talkMaps). */
const drafted = (map: SkillMap) => curatedForMap(map) === undefined && pageRoomOf(map) === undefined;

/** Whether a reply in another chat of a drafted map, in the hours before this answer that help counts, was help on this room (#668:
 * the tutor explained an idea in the first chat, and the same words in a fresh room were stored as the learner's own work). Read
 * from the chats themselves when an answer is graded, by the rule each chat's own answers are read by, so no copy can drift.
 * `asked` is when the answer was sent: a grade can come much later. A chat that cannot be read twice counts as help, since unsure
 * does, and the grade is kept. */
async function taughtInOtherChat(options: JudgeOptions, home: string, owner: string, roomId: string, asked: number): Promise<boolean> {
	const { store, readChat, conversationId } = options;
	if (!readChat) return false;
	const links = await store.mapLinks(home, [owner]);
	const all = [{ conversationId: home, roomId: undefined }, ...links.filter((link) => link.roomId === roomId)];
	// A question the learner kept in one of these chats, when it came back in a chat of its own.
	const came = () => returnedHelp(options, [...new Set([owner, ...options.learnerIds ?? []])], new Set(all.map((chat) => chat.conversationId)), new Date(asked));
	if (await came().catch(came).catch(() => true)) return true;
	const chats = all.filter((chat) => chat.conversationId !== conversationId);
	return (await Promise.all(chats.map(async (chat) => {
		const read = async () => {
			const [snapshot, checks] = await Promise.all([readChat(chat.conversationId), store.checks(chat.conversationId, [owner])]);
			return helpedIn(snapshot, checks, chat.roomId === undefined ? roomId : undefined, asked);
		};
		return read().catch(read).catch(() => true);
	}))).some(Boolean);
}

/** Whether a chat gave help in the hours before `asked`. A visit's help is on the room it was opened from. The first chat covers many
 * rooms, so there `roomId` is given: help between two graded answers is on the rooms either was graded or placed in, and any
 * other help there may be on every room. */
function helpedIn({ submissions, messages }: Snapshot, checks: readonly Check[], roomId: string | undefined, asked: number): boolean {
	const graded = (id: string | undefined) => checks.filter((check) => check.submissionId === id);
	return submissions.some((entry, index) => {
		if (entry.at !== undefined && (entry.at > asked || asked - entry.at >= spacedClearMs)) return false;
		// Nothing of a reply that the page holds back until it ends has been read while it runs.
		if (entry.shown?.held && !entry.outcome) return false;
		const reply = helpIn(messages.findLast((message) => message.role === 'assistant' && message.submissionId === entry.id));
		const answered = graded(entry.id);
		const afterRight = answered.length > 0 && answered.every((check) => check.kind !== 'placement' && check.result === 'correct');
		const early = entry.shown?.held ? undefined : entry.shown;
		const helped = entry.readBeforeCard === true || early?.beforeMark === true || (entry.cardHelp !== undefined && reply.visible)
			|| sawHelp({ ...reply, afterRight }) || (entry.openedOnNote === true && sawHelp(reply))
			|| (early !== undefined && sawHelp({ text: early.text, revealed: false, afterRight }));
		if (!helped || roomId === undefined) return helped;
		const next = graded(submissions[index + 1]?.id);
		return !answered.length || !next.length || [...answered, ...next].some((check) => check.roomId === roomId);
	});
}

/** How long an answer's grade waits for the grade of the answer before it, when that grade decides its help. */
const gradeWaitMs = 20_000;

/** The opening this conversation's screen showed, as the engine stored it on the first message's step when it was sent.
 * Rebuilt now, it can differ: whether a room shows its reading depends on what other visits have stored since
 * (room-start.ts studiedBefore), so an answer written under the reading was graded as the learner's own work when
 * another visit to the room was graded first (fresh Astra review, 2026-12-20). A step stored before openings were kept,
 * or a conversation with no linked room, rebuilds it. */
async function shownOpeningOf(store: SkillMapStore, conversationId: string, home: string, snapshot: Snapshot) {
	const first = snapshot.submissions[0]?.step;
	const start = first?.kind === 'room-help' ? first.start : first;
	const owner = userIdFromConversationId(conversationId);
	const roomId = start?.kind === 'room-start' && owner ? await store.linkedRoom(conversationId, [owner]) : undefined;
	if (start?.kind !== 'room-start' || !roomId) return findOpening(store, conversationId, home);
	const { kind: _kind, ...shown } = start;
	if (shown.keyIdeas) return { ...shown, roomId };
	// A step stored before the opening carried its key (PR 443) still says what the screen showed, reading included: the key
	// comes from the room's authored question with the same words. With none, no key is safe, and the answer is not graded.
	const authored = (await libraryAt(store, home, mapOwners(owner!, home)))?.checks.get(roomId)?.find((check) => check.prompt === shown.question);
	return authored ? { ...shown, keyIdeas: authored.keyIdeas, roomId } : null;
}

/** Waits up to `waitMs` for the grade of the answer before, and says whether it was right. One that never comes
 * (the grader skipped it, or the call failed) counts as not right, as before. Returns the checks it last read. */
async function previousGrade(store: SkillMapStore, conversationId: string, owner: string, previousId: string, waitMs: number) {
	const until = Date.now() + waitMs;
	for (;;) {
		const checks = await store.checks(conversationId, [owner]);
		const check = checks.find((each) => each.submissionId === previousId);
		if (check || Date.now() >= until) return { checks, right: check?.kind !== 'placement' && check?.result === 'correct' };
		await new Promise((done) => setTimeout(done, 250));
	}
}

/** Every tutor reply before learner turn `index` that marked a reveal, at the turn it answered. The tutor
 * names no room when it marks one; the grader names it when it grades the answer to that reply, and the
 * check keeps it (`helpRoomId`), so later grades and the map page read the room from stored checks. */
function revealsBefore(snapshot: Snapshot, index: number, replyTo: (id: string) => ProductMessage | undefined): RoomReveal[] {
	return snapshot.submissions.slice(0, index).flatMap((entry, turn) => revealed(replyTo(entry.id)) ? [{ turn }] : []);
}


/** The reply shows as the See it card alone: the reveal behind it is withheld until the learner chooses (reveal-consent.ts). */
function asksConsent(message: ProductMessage): boolean {
	return parseQuestionnaireDefinition(message.data?.questionnaire?.at(-1))?.kind === 'reveal-consent';
}

/** What the learner read: the reply text, and a card's prompt and choices. */
function questionOf(message: ProductMessage): string {
	const item = (message.data?.questionnaire?.[0] as QuestionnaireDefinition | undefined)?.items[0];
	return [message.text, ...(item ? [item.prompt, ...item.choices.map((choice) => `- ${choice.label}`)] : [])].join('\n');
}

/** One plain completion on the conversation's model, for the map and grade calls. With a trace scope,
 * each call's prompt and raw reply are written to the trace store, failures included. */
export function completeWith(config: ModelConfig, trace?: CallScope, signal?: AbortSignal): Complete {
	return async (prompt, shape) => {
		const context = normalizeContext({ messages: [{ role: 'user', content: prompt, timestamp: Date.now() }] });
		const end = trace ? await startCall(trace, config, context) : undefined;
		const reply = await operatorComplete(config, context, { signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
			...(shape && config.api === 'anthropic-messages' ? { onPayload: (body: unknown) => ({ ...body as object,
				output_config: { ...(body as { output_config?: object }).output_config, format: { type: 'json_schema', schema: shape } } }) } : {}) });
		await end?.(reply);
		// The provider's reason, never the prompt: the app logs only that a judge call failed.
		if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
			throw new Error(`The skill map call did not complete (${reply.stopReason}: ${reply.errorMessage ?? 'no reason given'}).`);
		}
		return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
	};
}

/** One model call that may carry a system prompt and tools, for the tutor evals (evals/tutor). Traced as completeWith is. */
export function converseWith(config: ModelConfig, trace?: CallScope): (context: Context) => Promise<AssistantMessage> {
	return async (context) => {
		const normal = normalizeContext(context);
		const end = trace ? await startCall(trace, config, normal) : undefined;
		const reply = await operatorComplete(config, normal, { signal: AbortSignal.timeout(60_000) });
		await end?.(reply);
		if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
			throw new Error(`The tutor call did not complete (${reply.stopReason}: ${reply.errorMessage ?? 'no reason given'}).`);
		}
		return reply;
	};
}
