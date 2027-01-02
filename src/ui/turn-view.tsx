import { askAgainUnder } from './ask-again.tsx';
import { KeepOnMap } from './keep-on-map.tsx';
import { createContext, Fragment, useContext, useEffect, useState } from 'react';
import { sheetIcon } from './tray.tsx';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import type { QuestionnaireAnswer } from '../questionnaire.ts';
import { compactMarkdownText } from './chat-markdown-parse.ts';
import { endsOnQuestion, Markdown, OpenSkillMap } from './chat-markdown.tsx';
import { QuestionCardSlot, type SureLevel } from './question-card.tsx';
import { displayLabel, isHelpAction, type DisplayedTurn } from './chat-turns.ts';
import { inkMarks, inkSegments } from './ink-marks.ts';
import type { LiveReplyView } from './live-reply.ts';
import { keepDraftsForSignIn, type AnswerFields, type QuestionDraft } from './client/chat-draft.ts';
import { checkTimeWords } from '../learning/skill-map-view.ts';
import { Questionnaire } from './questionnaire.tsx';
import { RevealMark } from './reveal-mark.tsx';
import { ToolList } from './tool-card.tsx';
import type { DisplayedToolCall } from './tool-state.ts';

/** The room the learner is in, and when its own check from memory opens: a room's ending says it under the map key
 * (onboarding, 2026-12-18). `guest` adds a quiet way to keep the map, which lives only in this browser.
 * `own`: the conversation has no room mark, and this is the one room of the map it drew (endingCheck). `earned`: what this
 * chat's pass earned, said above the time. `uncleared`: the map holds the room as still to clear. */
export const RoomCheck = createContext<{ title: string; at: string; guest: boolean; uncleared?: true; lastTried?: string; own?: true; earned?: string } | undefined>(undefined);

/** This conversation's map is one room from the learner's own page (loneRoom). Its ending shows "Open your map" without a
 * scroll on a phone: the key comes before the guest line, and `data-ending` tells the scroll to land on it.
 * `data-page-room` marks its reply on the way, so the scroll leaves a learner who moved where they are. */
export const PageRoom = createContext(false);

/** Under words that a stopped or failed reply left, or under the learner's words when it left none, so half an
 * explanation never reads as the whole one (#303). The latest such reply has RequestStateTurn instead. */
function StoppedNote({ stopped }: Pick<DisplayedTurn, 'stopped'>) {
	return stopped ? <p className="reply-stopped">{stopped === 'aborted' ? 'You stopped this reply.' : 'This reply did not finish.'}</p> : null;
}

type HistoryStepProps = {
	step: readonly DisplayedTurn[];
	index: number;
	previousReply?: DisplayedTurn;
	drafts?: ReadonlyMap<string, AnswerFields>;
	conversationId?: string;
};

export function HistoryStep({ step, index, previousReply, drafts, conversationId }: HistoryStepProps) {
	const help = step[0]?.cardHelp;
	const hintedQuestion = help?.kind === 'hint' && help.sourceId === previousReply?.submissionId
		? previousReply.questionnaire?.items[0]?.prompt : undefined;
	return <li className="history-step">
		<span className="history-step-mark" aria-hidden="true">{index + 1}</span>
		<div className="history-step-body">
			{step.map((item, turnIndex) => {
				const body = historyBodyText(item);
				const reveal = item.role === 'Assistant' && item.text.trim() ? item.reveal : undefined;
				const question = item.questionnaire?.items[0]?.prompt;
				const showQuestion = question && !(turnIndex === 1 && question === hintedQuestion);
				const showBody = body && (reveal || body !== question);
				const draft = item.submissionId ? drafts?.get(item.submissionId) : undefined;
				if (!showBody && !showQuestion && !draft) return <StoppedNote key={turnIndex} stopped={item.stopped} />;
				return <Fragment key={turnIndex}><div className={`history-turn ${item.role.toLowerCase()}${isHelpAction(item) ? ' turn-action' : ''}`}>
					{!reveal && <span className="sr-only">{displayLabel(item.role)}</span>}
					{item.page && <PageName name={item.page} />}
					{showBody && <p className={reveal ? 'reveal-copy' : undefined}>
						{reveal && <RevealMark reveal={reveal} />}{body}
					</p>}
					{showQuestion && <p className="history-question">{question}</p>}
					{draft && <aside className="history-draft" aria-label="Unsent draft in this tab">
						<p><strong>Unsent draft in this tab</strong></p>
						{item.questionnaire?.items[0]?.choices.filter(choice => draft.values.includes(choice.value)).map(choice =>
							<p key={choice.value}>{choice.label}</p>)}
						{draft.freeform && <p>{draft.freeform}</p>}
					</aside>}
					{askAgainUnder(item, conversationId, step[turnIndex + 1]?.submissionId)}
				</div><StoppedNote stopped={item.stopped} /></Fragment>;
			})}
		</div>
	</li>;
}

function historyBodyText(item: DisplayedTurn): string {
	if (item.role === 'You') return item.shownText ?? item.text;
	const compact = compactMarkdownText(item.shownText ?? item.text);
	if (compact || item.questionnaire) return compact;
	return item.tools?.map(call => call.name).join(', ') ?? '';
}

type ActiveTurnProps = {
	questionDraft?: QuestionDraft;
	item: DisplayedTurn;
	announce?: boolean;
	stagger?: boolean;
	/** The reply just landed live (not a reload): its question card is dealt in (transcript.css). */
	dealt?: boolean;
	interactive?: boolean;
	onQuestionnaireSubmit: (answers: QuestionnaireAnswer[]) => void;
	/** Set once the learner has tried this question. */
	onHint?: () => void;
	/** The hint the tutor gave for this reply's question, written on the back of its card; 'waiting' while it is written. */
	hint?: { text: string } | 'waiting';
	/** How sure the learner said they are of their answer to this reply's question (question-card.tsx). */
	sure?: SureLevel;
	onSure?: (level: SureLevel) => void;
	/** This reply ended a room (roomEnding): it offers the map, where the learner picks what comes next. `earlier`: an
	 * earlier reply did, and this one is the latest. It says none of that again (Jon, 2026-12-30: "it keeps popping up");
	 * a goal not on the map yet can still be kept from here, as nothing else keeps it. */
	roomDone?: boolean | 'earlier';
	/** The room this conversation is on. The map's "here" room can differ (a graded free-tutor answer can move it). */
	room?: string;
	/** The server stored this visit as practice (PR 588): its answers store no check, so the room's time cannot move. */
	practice?: boolean;
	/** On a learner turn: the reply to it, whose quotes of the learner's words are inked in the answer. */
	inkFrom?: string;
	/** That reply just landed live, so its ink is drawn now (ink-marks.css). */
	inkDrawn?: boolean;
	conversationId?: string;
	/** On a learner turn: the message its reply belongs to, once that reply is on screen. */
	answeredBy?: string;
	/** The latest turn: the request's own notice says how its reply ended. */
	latest?: boolean;
};

export function ActiveTurn({ item, announce, stagger, dealt, interactive, questionDraft, onQuestionnaireSubmit, onHint, hint, sure, onSure, roomDone, room, practice, inkFrom, inkDrawn, latest, conversationId, answeredBy }: ActiveTurnProps) {
	const pageRoom = useContext(PageRoom);
	const { role, text, questionnaire, modelRoute } = item;
	const reveal = role === 'Assistant' && text.trim() ? item.reveal : undefined;
	const asked = !interactive && questionnaire ? questionnaire.items.map(question => question.prompt).join('\n\n') : '';
	const shown = item.shownText ?? text;
	const activeCard = interactive && questionnaire;
	// The speaker is plain from the layout: the question has its own type and rules, and the learner's words sit
	// on the right. The name stays for screen readers, as in Earlier steps. "You asked for a hint" names who acted.
	const action = isHelpAction(item);
	const replyText = text.trim() || !asked ? text : asked;
	// A reply that ends on its question shows it as a card, and the card carries Hint; any other reply keeps Hint below it.
	const carded = role === 'Assistant' && (onHint !== undefined || hint !== undefined || onSure !== undefined) && endsOnQuestion(replyText, reveal, !questionnaire);
	const reply = <Markdown text={replyText} reveal={reveal} asks={!questionnaire} />;
	return <><div className={`turn ${role.toLowerCase()}${stagger ? ' stagger-item' : ''}${dealt ? ' dealt' : ''}`}
		aria-live={announce ? 'polite' : undefined}
		data-model-route={role === 'Assistant' ? modelRoute : undefined}
		data-ending={roomDone === true && pageRoom ? true : undefined}>
		{!reveal && !action && <span className="sr-only">{displayLabel(role)}</span>}
		{role === 'Assistant'
			? carded ? <QuestionCardSlot.Provider value={{ onHint, sure, onSure,
				hint: hint === 'waiting' ? hint : hint && { text: <Markdown text={hint.text} /> } }}>{reply}</QuestionCardSlot.Provider> : reply
			: <>{item.page && <PageName name={item.page} />}<p hidden={!shown} className={action ? 'turn-action' : undefined}>
				{action || !inkFrom ? shown : <InkedWords text={shown} reply={inkFrom} drawn={inkDrawn} />}</p></>}
		{askAgainUnder(item, conversationId, answeredBy, !item.stopped)}
		{item.tools && <ToolList calls={item.tools} />}
		{onHint && !carded && <Button variant="text" type="button" className="turn-hint" data-tone="help" onClick={onHint}>Hint</Button>}
		{/* Practice said so only in its opening, which folds away after the first answer (Fable audit, 2026-12-19). */}
		{practice && role === 'Assistant' && text.trim() && <p className="turn-practice">Practice. Answers here don’t count.</p>}
		{item.noLine && <p className="turn-practice">I don’t have one passage from your page to check an answer against, so this chat won’t end with a question to keep. We can still work on it here, or you can start again and say your goal another way.</p>}
		{roomDone === 'earlier' ? <KeepOnMap /> : roomDone && <RoomFoot dealt={dealt} room={room} practice={practice} />}
		{activeCard ? <Questionnaire key={item.submissionId} definition={activeCard} draft={questionDraft}
			canAskForHelp={Boolean(item.submissionId)} onSubmit={onQuestionnaireSubmit} /> : null}
	</div>{!latest && <StoppedNote stopped={item.stopped} />}</>;
}

type RoomFootProps = {
	dealt?: boolean;
	room?: string;
	practice?: boolean;
};

/** Where a room's ending leads: when its own check opens, and the map. Said once, under the ending: after that the map
 * strip or rail says when the room comes back and opens the map. */
function RoomFoot({ dealt, room, practice }: RoomFootProps) {
	const openMap = useContext(OpenSkillMap);
	const roomCheck = useContext(RoomCheck);
	const pageRoom = useContext(PageRoom);
	// A live reply lands before its answer is graded, so the map still holds the time the answer before it set. Keep the
	// line back until the room's latest answer changes; never show a time the answer just moved (audit thread, 2026-12-18).
	const [triedWhenLanded] = useState(() => dealt ? roomCheck?.lastTried ?? '' : undefined);
	const graded = practice || triedWhenLanded === undefined || (roomCheck?.lastTried ?? '') !== triedWhenLanded;
	const checkAt = roomCheck && (roomCheck.title === room || (room === undefined && roomCheck.own)) && graded && Date.parse(roomCheck.at) > Date.now() ? roomCheck : undefined;
	const guestLine = checkAt?.guest && <p className="turn-room-guest">
		<a href="/login.html" onClick={() => keepDraftsForSignIn()}>Sign in to keep this map.</a> Until then it is only in this browser, and clearing cookies loses it.</p>;
	return <>
		{/* First, so what a press did is said where the button was: the lines below come with the map. */}
		<KeepOnMap />
		{!practice && checkAt?.earned && <p className="turn-room-earned">{checkAt.earned}</p>}
		{/* Said once: what a pass earned, above, already says how much is left to clear the room. */}
		{checkAt && <p className="turn-room-check"><span className="turn-room-check-room">{checkAt.title}</span> · {checkAt.uncleared && (practice || !checkAt.earned) && 'Not cleared yet. '}Check from memory {checkTimeWords(checkAt.at, Date.now())}, on Home.</p>}
		{!pageRoom && guestLine}
		{typeof openMap === 'function' && <p className="turn-map-link">
			<Button type="button" variant="tint" id="room-done-map" onClick={openMap}>Open your map</Button></p>}
		{pageRoom && guestLine}
	</>;
}

/** The page that went with the learner's words: its name only, as the tutor has the rest. */
function PageName({ name }: { name: string }) {
	return <p className="turn-page">{sheetIcon}<span className="sr-only">With your page </span><span>{name}</span></p>;
}

function InkedWords({ text, reply, drawn }: { text: string; reply: string; drawn?: boolean }) {
	return inkSegments(text, inkMarks(text, reply)).map((part, index) => part.marked
		? <span key={index} className={`ink-mark${drawn ? ' is-drawing' : ''}`}>{part.text}</span>
		: part.text);
}

type PendingTurnProps = {
	cancelDisabled: boolean;
	onCancel: () => void;
	tools: readonly DisplayedToolCall[];
	view: LiveReplyView;
};

export function PendingTurn({ cancelDisabled, onCancel, tools, view }: PendingTurnProps) {
	const pageRoom = useContext(PageRoom);
	const [delayed, setDelayed] = useState(false);
	const waitingForText = !view.markdown && !cancelDisabled;
	useEffect(() => {
		if (!waitingForText) return;
		const timeout = window.setTimeout(() => setDelayed(true), 10_000);
		return () => window.clearTimeout(timeout);
	}, [waitingForText]);
	// One plain status line. No shimmer and no toggle: there are no reasoning steps to open. It shows only until the
	// reply's first words arrive; the words then take its place, and Stop still says the reply is running.
	// Stop takes the Send key's place while the reply runs (the composer is locked then), so it sits where the
	// learner's thumb already is.
	const stop = <Button size="icon" className="composer-stop" type="button" disabled={cancelDisabled}
		aria-label={cancelDisabled ? 'Stopping…' : 'Stop reply'} onClick={onCancel}>
		<svg className="composer-stop-icon" viewBox="0 0 16 16" aria-hidden="true">
			<rect x="4.5" y="4.5" width="7" height="7" rx="1" fill="currentColor" />
		</svg>
	</Button>;
	const sendSlot = typeof document === 'undefined' ? null : document.querySelector('#chat .composer-send');
	return <div className="turn pending" role="status" aria-live="polite" aria-label="Waiting for Socratink" data-page-room={pageRoom ? true : undefined}>
		{!view.markdown && <p className="thinking-label"><span className="thinking-dots" aria-hidden="true">•••</span>Thinking</p>}
		{sendSlot ? createPortal(stop, sendSlot) : stop}
		<p className="pending-latency" hidden={!delayed || !waitingForText}>Taking longer than usual.</p>
		<Markdown text={view.markdown} reveal={view.reveal} streaming />
		<ToolList calls={tools} />
	</div>;
}
