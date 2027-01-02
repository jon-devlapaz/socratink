import { ChatApiError, type WireReply } from '../config/chat-wire.ts';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AuthGateCard, type GateReason } from './chat-gate.tsx';
import './chat-gate.css';
import { loadAuthProviders, type AuthProviders } from './session.ts';
import {
	ChatRequestCoordinator,
	conversationSwitchGuidance,
	conversationWasChosen,
	chatRequestControls,
	guestTurnsNotice,
	guestRetryRefused,
	guestTurnsSpent,
	isGuestCardOnlyError,
	isGuestTurnLimitError,
	type ChatRequestState,
	openChatConversation,
	startNewChatConversation,
	unfinishedReplyFromHistory,
	unsettledSubmissionFromHistory,
	watchChatConversationReset,
	switchChatConversation,
	announceChatTurnSettled,
	watchChatTurnSettled,
} from './client/conversation.ts';
import { checkTrayOwner } from './client/tray-owner.ts';
import { pageGoals, takeGoal } from './client/page-goals.ts';
import { forgetGuest, watchForgottenGuest } from './client/forget-guest.ts';
import { onHome, tray } from './client/tray.ts';
import { unwindBackSteps } from './client/back-steps.ts';
import { mountChatDraft, openQuestionDraft, practiceStart, roomStart, takeHomeDraft, keepDraftsForSignIn } from './client/chat-draft.ts';
import { fetchOpening } from './client/discovery.ts';
import { homeScreenEvent } from './discovery.tsx';
import { asksForMap } from './map-ask.tsx';
import { RoomOpening } from './room-opening.tsx';
import type { ConversationOpening as Opening } from '../server/room-start.ts';
import { mountUnsentWork } from './client/unsent-work.ts';
import { attachTranscriptScroll } from './transcript-scroll.ts';
import { endsOnQuestion } from './chat-markdown.tsx';
import type { SureLevel } from './question-card.tsx';
import {
	keepsQuestionDraft,
	questionsWithDrafts,
	displayedAssistantTurn,
	displayedLearnerTurn,
	foldedHint,
	groupEarlierSteps,
	hintRequestText,
	offersHint,
	roomEnded,
	roomEnding,
	splitCurrentTurns,
	submittedCardAnswer,
	visibleTurnsFromHistory,
	type DisplayedTurn,
} from './chat-turns.ts';
import { modelRouteLabel } from '../config/model-route.ts';
import {
	formatQuestionnaireAnswers,
	questionnaireFromReplyData,
	type CardAnswer,
	type CardHelpAction,
} from '../questionnaire.ts';
import { revealToolName, revealFromReply } from '../reveal.ts';
import {
	applyToolStreamEvent,
	type DisplayedToolCall,
} from './tool-state.ts';
import { mountDictation } from './dictation.ts';
import { createLiveReply } from './live-reply.ts';
import { KeepOnMap } from './keep-on-map.tsx';
import { ActiveTurn, HistoryStep, PendingTurn } from './turn-view.tsx';
import { requireElement } from './dom.ts';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import {
	applyRequestControlState,
	RequestStateTurn,
	focusAfterRequestStatePaint,
} from './chat-request-view.tsx';

type PaintKind = 'restore' | 'new-turn' | 'hold';
type SendSource =
	| { kind: 'composer' }
	// Hint sends words the learner did not type, so like a card they never go back in the composer.
	| { kind: 'hint' }
	| { kind: 'card'; cardHelp?: CardHelpAction; cardAnswer?: CardAnswer }
	| { kind: 'retry'; attempt: Extract<ChatRequestState, { kind: 'terminal' }> };

export type TranscriptContent = { history: ReactNode; active: ReactNode; questionActive: boolean;
	/** The answer whose reply ended this chat's room, once one did. */
	endedBy?: string;
	/** Set while a question the learner kept waits on its card (ask-again.css): answers it with "I don't know yet". */
	dontKnow?: () => void;
	/** The room on screen, which the screen's heading names. */
	room?: string;
	/** Counts up each time the learner asks for the map, and is 0 once they write on. */
	mapAsks?: number };

export function mountChatSurface(options: Readonly<{
	userId: string;
	aliases: readonly string[];
	/** Curated maps are on, so a conversation can be a room begun from the library. */
	library?: boolean;
	onStartOverDisabledChange: (disabled: boolean) => void;
	onTranscriptChange: (content: TranscriptContent) => void;
}>) {
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const elements = queryChatSurface();
	const {
		form,
		input,
		messages,
		card,
		activeTurn,
		trailToggle,
		trailLabel,
		dictationToggle,
		dictationStatus,
	} = elements;
	const dictation = mountDictation({
		input,
		toggle: dictationToggle,
		status: dictationStatus,
		onSendRequested: () => form.requestSubmit(),
	});
	const conversation = openChatConversation(options.userId, options.aliases);
	const storageNotice = requireElement<HTMLElement>('#storage-notice');
	const guestNotice = requireElement<HTMLElement>('#guest-turns-notice');
	if (!conversation.placeSaved) {
		storageNotice.textContent = 'Reloading this page could lose your place in this chat. You can keep chatting in this tab.';
	}
	const draft = mountChatDraft(input, conversation.id);
	// A conversation begun at a room ("Start with") opens on that room. Code wrote the opening, so the
	// room shows at once and its question as soon as the server answers; nothing is sent for the learner.
	// The server is the source: any conversation linked to a curated room has an opening, in any browser.
	// The local mark only lets the room show before the server answers.
	const mark = roomStart(conversation.id);
	// Practice on a drafted room has no authored opening: the room's name and goal stay, never Home (chat-draft.ts).
	const practice = practiceStart(conversation.id);
	let opening: Opening | 'none' | 'failed' | undefined;
	const roomShown = () => typeof opening === 'object' ? opening : opening === 'none' ? practice : mark ?? practice;
	// A short room rests on the composer, so a room shown before its lesson and question would grow upward
	// when they come: the title jumped 465px on a phone reload (prod, 2026-12-13). Wait for the question, so
	// the room paints once, where it stays. A slow server shows the room as it is after a moment.
	let roomWaited = false;
	/** Set by appendAssistantReply for the one paint that shows the reply that just landed (transcript.css deal). */
	let dealReply = false;
	const roomWaitMs = 1500;
	/** How long a guest with no turns left waits for the sign-in ways before the conversation shows without them. */
	const gateWaitMs = 1000;
	/** Set while the opening is being read, so a first message waits for the question it will be checked against. */
	let openingLoad: Promise<void> | undefined;
	let openingRefused = false;
	function loadOpening() {
		const load = readOpening().finally(() => { if (openingLoad === load) openingLoad = undefined; });
		openingLoad = load;
		return load;
	}
	async function readOpening() {
		opening = undefined;
		if (!roomWaited) window.setTimeout(() => {
			if (roomWaited) return;
			roomWaited = true;
			void paint('restore');
		}, roomWaitMs);
		opening = await fetchOpening(conversation.id);
		roomWaited = true;
		void paint('restore');
	}
	const cardDraft = openQuestionDraft(conversation.id);
	function hasCardWork() {
		if (cardDraft.hasWork()) return true;
		const question = activeTurn.querySelector('.questionnaire');
		if (!question) return false;
		if (question.querySelector('[data-state="checked"], [aria-checked="true"]')) return true;
		return [...question.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[type="text"], textarea')]
			.some((field) => field.value.trim() !== '');
	}
	const unsentWork = mountUnsentWork(options.userId, () => Boolean(input.value.trim()) || hasCardWork());
	const liveTools: DisplayedToolCall[] = [];
	const quietToolIds = new Set<string>();
	let liveReply = createLiveReply('');
	let liveTextShown = false;
	let liveFrame = 0;
	const requests = new ChatRequestCoordinator(conversation, {
		onEvent: (event) => {
			const replyChanged = liveReply.apply(event);
			const toolsChanged = !isQuietToolStreamEvent(event, quietToolIds) && applyToolStreamEvent(liveTools, event);
			if ((replyChanged || toolsChanged) && !liveFrame) liveFrame = requestAnimationFrame(paintLiveText);
		},
	});
	let trailOpen = false;
	let hasEntered = false;
	/** The learner opened this conversation, and it has not shown yet. */
	let arriving = conversationWasChosen();
	let turns: DisplayedTurn[] = [];
	let requestState: ChatRequestState = requests.state;
	const transcript = attachTranscriptScroll(card);
	let history: ReactNode = null;
	let visibleTurns: ReactNode = null;
	/** How sure the learner said they are, per question card, keyed by the reply that asked it; sent with the answer. */
	const sureFor = new Map<string, SureLevel>();
	/** The reply whose question the next typed message answers, and whether its hint is being written on its card. */
	let answering: string | undefined;
	let hintOnCard = false;
	let status: ReactNode = null;
	/** How often the learner asked for the map since their last message: the app answers over the writing box, until they write on. */
	let mapAsks = 0;
	let questionActive = false;
	let paintVersion = 0;
	// A card send is wire text the learner never typed, so it never
	// goes back in the composer (#269). A retry keeps its first send's source.
	let lastSendTyped = false;
	/** A send is waiting to know whose tray this is, so a second press adds nothing. */
	let askingWhose = false;

	// While the server still admits answers to an open card (#185), a refused
	// refused send leaves the card usable.
	function cardOpenAtLimit(state: ChatRequestState): boolean {
		return isGuestCardOnlyError(state) && Boolean(turns.at(-1)?.questionnaire);
	}

	function composerClosed(): boolean {
		return chatRequestControls(requests.state).composerLocked || guestTurnsSpent(requests.guestTurnsUsed, requests.state);
	}

	function cardLocked(state: ChatRequestState): boolean {
		return chatRequestControls(state).composerLocked && !cardOpenAtLimit(state);
	}

	function renderTranscript() {
		const pending = requestState.kind === 'waiting' || requestState.kind === 'canceling';
		const view = requestState.kind === 'waiting' ? liveReply.view() : { markdown: '' };
		if (view.markdown) liveTextShown = true;
		const active = <>
			{visibleTurns}
			{pending && !hintOnCard ? <PendingTurn
				view={view}
				tools={liveTools}
				cancelDisabled={requestState.kind === 'canceling'}
				onCancel={() => void runRequestCommand(requests.cancel())}
			/> : pending ? null : status}
			{turns.at(-1)?.role === 'You' && roomEnded(turns) && <div className="turn"><KeepOnMap /></div>}
		</>;
		flushSync(() => options.onTranscriptChange({ history, active, questionActive, endedBy: roomEnding(turns)?.submissionId, room: roomShown()?.roomTitle, mapAsks, dontKnow: onCard() ? () => void sendMessage('I don’t know yet', { kind: 'card' }) : undefined }));
		document.body.classList.toggle('from-memory', onCard());
	}

	/** A question the learner kept is on its card, with no answer sent yet. */
	const onCard = () => typeof opening === 'object' && opening.move === 'again' && turns.length === 0;

	function paintLiveText() {
		liveFrame = 0;
		if (requestState.kind === 'waiting') transcript.grow(renderTranscript);
	}

	let providersAnswer: Promise<AuthProviders> | undefined;
	function gateProviders(): Promise<AuthProviders> {
		return providersAnswer ??= loadAuthProviders();
	}

	let guestNoticeWords = '';
	/** Unchanged words keep their link, so a repaint never drops its focus. */
	function showGuestNotice(words: string) {
		if (words === guestNoticeWords) return;
		guestNoticeWords = words;
		const link = document.createElement('a');
		link.href = '/login.html';
		link.textContent = 'Sign in';
		link.addEventListener('click', () => keepDraftsForSignIn());
		guestNotice.replaceChildren(...(words ? [`${words} `, link, ' to keep learning.'] : []));
	}

	async function guestGate(reason: GateReason): Promise<ReactNode> {
		const answer = gateProviders();
		const providers = await Promise.race([answer, new Promise<undefined>((resolve) => window.setTimeout(resolve, gateWaitMs))]);
		// A slow answer never holds the conversation back: it shows now, and the card joins it when the answer comes.
		if (!providers) {
			void answer.then(() => paint('hold'));
			return null;
		}
		return providers.google || providers.github ? <AuthGateCard providers={providers} reason={reason} /> : null;
	}

	async function requestStateElement(
		state: Extract<ChatRequestState, { kind: 'recovery' | 'terminal' }>,
	) {
		if (isGuestTurnLimitError(state)) {
			const providers = await gateProviders();
			if (providers.google || providers.github) {
				const reason = cardOpenAtLimit(state) ? 'card-still-open' : !lastSendTyped ? 'answer-not-sent' : 'typed';
				return <AuthGateCard providers={providers} reason={reason} />;
			}
		}
		return <RequestStateTurn state={state} onAction={guestRetryRefused(requests.guestTurnsUsed, state) ? undefined : async () => {
			if (state.kind === 'recovery') {
				await reconnect();
			} else {
				// Words in the composer replace a refused message the learner typed, never a refused press.
				const text = state.outcome === 'not-admitted' && lastSendTyped ? input.value.trim() || state.text : state.text;
				await sendMessage(text, { kind: 'retry', attempt: state });
			}
		}} />;
	}

	function setTrailOpen(open: boolean) {
		trailOpen = open && messages.childElementCount > 0;
		trailToggle.setAttribute('aria-expanded', String(trailOpen));
		messages.hidden = !trailOpen;
		if (trailOpen) {
			transcript.stopFollowing();
			transcript.scrollToStart();
			return;
		}
		transcript.pinCurrentStart();
	}

	function syncTrail() {
		const count = messages.childElementCount;
		trailToggle.hidden = count === 0;
		trailLabel.textContent = count === 1 ? '1 earlier step' : `${count} earlier steps`;
		if (count === 0) {
			trailOpen = false;
			trailToggle.setAttribute('aria-expanded', 'false');
			messages.hidden = true;
			return;
		}
		messages.hidden = !trailOpen;
	}

	/** Opening a room loads the page again, so focus fell to the page's top and nothing said where the learner was
	 * (simulated keyboard learner, 2026-12-26). As on Home's screens, it goes to the heading, once: when the
	 * conversation and its opening have been read, and only while nothing else holds it. */
	function arriveAtHeading(kind: PaintKind, empty: boolean) {
		if (kind !== 'restore') arriving = false;
		if (!arriving || requestState.kind === 'restoring' || (opening === undefined && !roomWaited)) return;
		arriving = false;
		if (!empty && (!document.activeElement || document.activeElement === document.body)) elements.heading.focus({ preventScroll: true });
	}

	async function paint(kind: PaintKind, landing: 'start' | 'live-edge' = 'start') {
		const version = ++paintVersion;
		const render = async () => {
			const { earlier, current } = splitCurrentTurns(turns);
			if (kind === 'new-turn' && hasEntered && !reduceMotion && activeTurn.childElementCount > 0) {
				activeTurn.classList.add('is-exiting');
				await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
				activeTurn.classList.remove('is-exiting');
			}
			const spent = guestTurnsSpent(requests.guestTurnsUsed, requestState) && !current.at(-1)?.questionnaire;
			const state = requestState;
			const gate = spent && (state.kind !== 'terminal' || guestRetryRefused(requests.guestTurnsUsed, state))
				? await guestGate(state.kind === 'terminal' && state.outcome === 'failed' ? 'reply-failed' : 'typed') : null;
			const nextStatus = gate ?? (state.kind === 'recovery' || state.kind === 'terminal' ? await requestStateElement(state) : null);
			if (version !== paintVersion) return;
			status = nextStatus;
			showGuestNotice(gate ? '' : guestTurnsNotice(requests.guestTurnsUsed, requestState));
			questionActive = Boolean(current.at(-1)?.questionnaire) && !cardLocked(requestState);
			const draftIds = questionsWithDrafts(turns);
			const questionDraft = questionActive ? cardDraft.forQuestion(draftIds.current) : undefined;
			if (turns.at(-1)?.role === 'Assistant') cardDraft.retain(draftIds);
			const earlierDrafts = cardDraft.earlierDrafts(draftIds.earlier);
			const steps = groupEarlierSteps(earlier).map((step, index, steps) =>
				<HistoryStep key={index} step={step} index={index} previousReply={steps[index - 1]?.at(-1)}
					drafts={earlierDrafts} conversationId={conversation.id} />);
			const room = roomShown();
			const loaded = typeof opening === 'object' ? opening : undefined;
			// The opening stays in view, with its question, until the tutor's first reply lands.
			// A question that came back stays on its card with the answer until the learner writes on, so the feedback is read beside both.
			const answered = loaded?.move === 'again' && turns.filter((turn) => turn.role === 'You').length === 1;
			const opensRoom = room && (answered || !turns.some((turn) => turn.role === 'Assistant'));
			document.body.classList.toggle('answered-from-memory', answered);
			const waiting = opening === undefined && !roomWaited && turns.length === 0;
			const openingView = room && !waiting && <RoomOpening key="room-opening" room={room} opening={loaded} said={mark?.said} skipped={mark?.skipped}
				earlier={!opensRoom} settled={opening === 'none'} failed={opening === 'failed'} onRetry={() => void loadOpening()} />;
			history = room && !opensRoom ? [openingView, ...steps] : steps;
			// Only the paint that adds a live reply deals its card: a later paint of the same turn must not deal it again.
			const deal = dealReply && hasEntered;
			dealReply = false;
			const hint = offersHint(turns) && !composerClosed();
			const ending = roomEnding(turns);
			const carded = (turn: DisplayedTurn) => endsOnQuestion(turn.text, turn.text.trim() ? turn.reveal : undefined, !turn.questionnaire);
			const folded = foldedHint(current, requestState.kind === 'waiting', carded);
			hintOnCard = folded?.hint === 'waiting';
			const askedAt = folded ? folded.question : current.at(-1)?.role === 'Assistant' ? current.length - 1 : -1;
			const asking = current[askedAt];
			answering = asking && carded(asking) && !composerClosed() ? asking.submissionId : undefined;
			visibleTurns = current.map((item, index) => {
				if (folded?.hidden.has(index)) return null;
				const last = index === current.length - 1;
				const reply = item.role === 'You' && current[index + 1]?.role === 'Assistant' ? current[index + 1] : undefined;
				return <ActiveTurn key={`${earlier.length + index}-${item.role}`}
					item={item}
					latest={last}
					inkFrom={reply?.text}
					inkDrawn={deal && index + 1 === current.length - 1}
					questionDraft={last ? questionDraft : undefined}
					announce={kind === 'hold' && last}
					stagger={kind === 'hold' && hasEntered && !reduceMotion && last && item.role !== 'Assistant'}
					dealt={deal && last && item.role === 'Assistant'}
					interactive={last && Boolean(item.questionnaire) && !cardLocked(requestState)}
					onHint={last && hint ? () => void sendMessage(hintRequestText, { kind: 'hint' }) : undefined}
					hint={folded?.question === index ? folded.hint : undefined}
					sure={item.submissionId ? sureFor.get(item.submissionId) : undefined}
					onSure={index === askedAt && answering ? (level) => { sureFor.set(answering!, level); } : undefined}
					roomDone={last && item.role !== 'You' && ending && (item === ending || 'earlier')}
					room={room?.roomTitle}
					practice={loaded?.mode === 'practice'}
					conversationId={conversation.id}
					answeredBy={reply?.submissionId}
					onQuestionnaireSubmit={(answers) => {
						if (!item.questionnaire) return;
						const kind = answers[0]?.help;
						const cardHelp = kind && item.submissionId ? { kind, sourceId: item.submissionId } : undefined;
						void sendMessage(formatQuestionnaireAnswers(item.questionnaire, answers),
							{ kind: 'card', cardHelp, cardAnswer: submittedCardAnswer(item, answers[0]) });
					}}
				/>;
			});
			// One shape with or without the opening, so the learner's words keep their node when the first reply moves
			// the opening to Earlier steps, and glide from where they stood (transcript-scroll.ts).
			visibleTurns = <>{opensRoom && openingView}{visibleTurns}</>;
			renderTranscript();
			syncTrail();
			if (kind === 'new-turn' || kind === 'hold') hasEntered = true;
			document.body.classList.toggle('encounter-active', turns.length > 1);
			const nothingSaidYet = current.length === 0 && requestState.kind === 'idle';
			const empty = nothingSaidYet && !room;
			if (document.body.classList.contains('conversation-empty') !== empty) snapStageBottom();
			document.body.classList.toggle('conversation-empty', empty);
			// As the page loads, the composer's place is not known until the conversation is read: at the foot of a chat, or up
			// in Home. A chat opened later keeps the composer it has.
			const unread = requestState.kind === 'restoring' && current.length === 0 && !room;
			pageRead ||= !unread;
			document.body.classList.toggle('conversation-unread', !pageRead);
			arriveAtHeading(kind, empty);
			syncSendButton();
			// A blank Home takes back words left in Home's composer when a room or a goal's chat was opened from it (chat-draft.ts).
			if (empty && !input.value) {
				const kept = takeHomeDraft(options.userId);
				if (kept) { input.value = kept; input.dispatchEvent(new Event('input', { bubbles: true })); }
			}
			// The library sets its own Home placeholder (discovery.tsx): its list already names recursion.
			input.placeholder = opensRoom && nothingSaidYet ? (loaded?.move === 'again' ? 'Write your answer' : loaded?.move === 'due' ? (loaded.question ? 'Answer from memory' : 'Ask for a check')
				: opening === 'none' ? 'Your message' : 'Your answer')
				: nothingSaidYet ? input.dataset.homePlaceholder ?? 'e.g. recursion, or why tides happen' : 'Your reply';
			document.body.classList.toggle('questionnaire-active', questionActive);
			unsentWork.sync();
		};

		switch (kind) {
			case 'hold':
				await transcript.hold(render, landing, dealReply && hasEntered);
				return;
			case 'new-turn':
				await render();
				transcript.followCurrentStep();
				return;
			case 'restore':
				await render();
				transcript.pinCurrentStart();
				return;
			default: {
				const exhaustive: never = kind;
				return exhaustive;
			}
		}
	}

	function applyRequestControls(state: ChatRequestState) {
		applyRequestControlState(state, elements);
		const spent = guestTurnsSpent(requests.guestTurnsUsed, state);
		if (spent) elements.input.disabled = elements.button.disabled = true;
		syncSendButton();
		options.onStartOverDisabledChange(chatRequestControls(state).startOverDisabled);
		dictation.setEnabled(!chatRequestControls(state).composerLocked && !spent);
	}

	watchForgottenGuest(options.userId);
	watchChatConversationReset(() => {
		cardDraft.clear();
		draft.clear();
		unwindBackSteps(() => location.reload());
	}, () => { storageNotice.textContent = conversationSwitchGuidance; });
	// Another tab's turn settled: an idle tab shows it. A busy tab keeps its own state.
	let settledElsewhere = false;
	watchChatTurnSettled(conversation.id, async () => {
		settledElsewhere = true;
		const typing = document.activeElement === input;
		await restoreConversation();
		if (typing && !input.disabled) input.focus();
	});
	trailToggle.addEventListener('click', () => setTrailOpen(!trailOpen));

	const composerShell = requireElement<HTMLElement>('.composer-shell');
	const mapAnswer = requireElement<HTMLElement>('#map-answer');
	new ResizeObserver(() => {
		const noticeHeight = storageNotice.offsetHeight;
		const grow = noticeHeight + guestNotice.offsetHeight + mapAnswer.offsetHeight
			+ input.offsetHeight - parseFloat(getComputedStyle(input).minHeight);
		document.documentElement.style.setProperty('--composer-grow', `${Math.max(0, grow)}px`);
		document.documentElement.style.setProperty('--storage-notice-height', `${noticeHeight}px`);
	}).observe(composerShell);

	// The field's last lines fade under the send controls. While the caret is at
	// the end, keep the line being typed above the fade (#194).
	function keepEndInView() {
		const end = input.value.length;
		if (input.selectionStart === end && input.selectionEnd === end) input.scrollTop = input.scrollHeight;
	}
	input.addEventListener('input', keepEndInView);
	input.addEventListener('keyup', keepEndInView);

	// Send waits for words, so an empty press never reaches the browser's own
	// "fill out this field" bubble. The composer's lock still wins.
	// A draft over the length limit is told so above the writing card while it is written: the learner heard only
	// after pressing Send (break-ui, 2026-12-17). Send stays live, so the "Not sent" block and its Send again still work.
	const over = document.getElementById('composer-over');
	/** The goal standing faintly in an empty writing field on Home. */
	function goalShown() { return onHome() && !input.value ? pageGoals.current() : undefined; }
	function syncSendButton() {
		// Return or a space on a goal writes nothing, so the goal stays: a field of blanks would only hide it.
		if (input.value && !input.value.trim() && onHome() && pageGoals.current()) input.value = '';
		const empty = !input.value.trim() && !goalShown();
		const tooLong = learnerMessageLengthError(input.value);
		if (over) {
			over.textContent = tooLong ?? '';
			over.hidden = !tooLong;
		}
		elements.button.disabled = input.disabled || empty || (onHome() && tray.waits());
		elements.button.toggleAttribute('data-empty', empty && !input.disabled);
	}
	input.addEventListener('input', syncSendButton);
	tray.subscribe(syncSendButton);
	pageGoals.subscribe(syncSendButton);
	window.addEventListener(homeScreenEvent, syncSendButton);

	input.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			if (input.value.trim() || goalShown()) form.requestSubmit();
		}
		// Tab turns to the next goal, and leaves the field after the last one.
		if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && goalShown() && pageGoals.next()) event.preventDefault();
		// The arrow that would step past the goal writes it in, to change before it is sent.
		const goal = event.key === 'ArrowRight' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey ? goalShown() : undefined;
		if (goal) { event.preventDefault(); takeGoal(goal); }
	});

	/** A swipe on the field turns the goals as Tab does. */
	let swipeFrom: Touch | undefined;
	input.addEventListener('touchstart', (event) => { swipeFrom = event.touches.length === 1 && goalShown() ? event.touches[0] : undefined; }, { passive: true });
	input.addEventListener('touchend', (event) => {
		const to = event.changedTouches[0];
		if (!swipeFrom || !to) return;
		const across = to.clientX - swipeFrom.clientX;
		if (Math.abs(across) > 40 && Math.abs(across) > 2 * Math.abs(to.clientY - swipeFrom.clientY)) pageGoals.turn(across < 0 ? 1 : -1);
		swipeFrom = undefined;
	}, { passive: true });

	async function sendMessage(text: string, source: SendSource) {
		const retryOf = source.kind === 'retry' ? source.attempt : undefined;
		// All that decides what this press carries, read here and again once every wait below is over.
		const typed = source.kind === 'composer' || retryOf?.outcome === 'not-admitted';
		// The app answers this itself, from Send and from Send again on words that were refused. On a first screen there is no chat to ask about.
		if (typed && asksForMap(text) && !document.body.classList.contains('conversation-empty')) {
			if (input.value.trim() === text) {
				input.value = '';
				input.dispatchEvent(new Event('input', { bubbles: true }));
			}
			mapAsks += 1;
			renderTranscript();
			return;
		}
		const carries = () => {
			const withPage = (source.kind === 'composer' || Boolean(retryOf)) && (onHome() || tray.sendingTo(conversation.id));
			return { withPage, pageId: withPage ? tray.page()?.id : undefined, words: typed ? input.value.trim() : text };
		};
		const pressed = carries();
		// A file still being read can't go yet, and the message doesn't go without it. Send is off then; the keyboard and Send again end here.
		if (pressed.withPage && tray.read().reading) return;
		// Until the tutor has replied once, a message answers the opening question: never send it while that question
		// is still being read, as after the server refused an answer to a question that had changed.
		if (!turns.some((turn) => turn.role !== 'You')) {
			// After a refusal the learner must see the question their answer now goes to. A press made before it
			// showed loads it and sends nothing: the next send is theirs to make, with the question in front of them.
			if (openingRefused && (openingLoad || typeof opening !== 'object')) { await (openingLoad ?? loadOpening()); return; }
			if (openingLoad) await openingLoad;
		}
		if (!retryOf && (source.kind === 'card' ? cardLocked(requests.state) : composerClosed())) return;
		// Never send without the page the learner sees beside their words.
		if (pressed.withPage && tray.holds()) {
			if (askingWhose) return;
			askingWhose = true;
			await checkTrayOwner().finally(() => { askingWhose = false; });
			// Someone else is here now: their page is about to load, and nothing leaves this one.
			if (tray.holds()) return;
		}
		// Another page, other words, or Home left behind: that needs a press of its own.
		const now = carries();
		if (now.withPage !== pressed.withPage || now.pageId !== pressed.pageId || now.words !== pressed.words) return;
		const page = pressed.withPage ? tray.page() : undefined;
		const goalLine = page ? pageGoals.lineFor(page.id, text) : undefined;
		if (!retryOf) lastSendTyped = source.kind === 'composer';
		mapAsks = 0;
		liveTools.length = 0;
		quietToolIds.clear();
		liveTextShown = false;
		const submittedDraft = typed && input.value.trim() === text
			? input.value : undefined;
		const previous = turns.at(-1);
		const replacesAttempt = retryOf && previous?.role === 'You' && previous.text === retryOf.text;
		const before = replacesAttempt ? turns.slice(0, -1) : turns;
		const cardHelp = source.kind === 'card' ? source.cardHelp
			: replacesAttempt && previous.text === text ? previous.cardHelp : undefined;
		const cardAnswer = source.kind === 'card' ? source.cardAnswer
			: replacesAttempt && previous.text === text ? previous.cardAnswer : undefined;
		// A retry of a message the server took once carries its page there (engine.ts), so its name stays on the turn.
		const pageName = page?.name ?? (replacesAttempt ? previous.page : undefined);
		const learnerTurn: DisplayedTurn = { ...displayedLearnerTurn(text, before.at(-1)?.questionnaire, cardHelp, cardAnswer), ...(pageName && { page: pageName }) };
		if (page) tray.sending(conversation.id);
		liveReply = createLiveReply(text, cardHelp?.kind);
		if (submittedDraft !== undefined) draft.sending(submittedDraft, before.filter((turn) => turn.role === 'You').length);
		// How sure the learner said they were goes with a typed answer to the card they marked, never with a help press.
		const level = source.kind === 'composer' && answering ? sureFor.get(answering) : undefined;
		const result = requests.start(text, {
			page,
			goalLine,
			cardHelp,
			cardAnswer,
			...(level === undefined ? {} : { confidence: level === 2 ? 'sure' as const : 'unsure' as const }),
			// The first message answers the question this screen shows: the server refuses it if that question has changed.
			...(!before.some((turn) => turn.role !== 'You') && typeof opening === 'object' && opening.question ? { shown: opening.question,
				// The reading above it, if any: the server keeps it on the answer even when it would no longer open on it.
				...('reading' in opening && opening.reading ? { shownReading: opening.reading.title } : {}) } : {}),
			onAdmitted() {
				if (page) tray.sent();
				if (!keepsQuestionDraft(learnerTurn, before.at(-1)?.questionnaire)) cardDraft.discard(questionsWithDrafts(before).current);
				if (submittedDraft !== undefined) draft.taken();
				if (submittedDraft === undefined || input.value !== submittedDraft) return;
				input.value = '';
				draft.clear();
			},
		});
		requestState = requests.state;
		applyRequestControls(requestState);
		if (requestState.kind === 'terminal') {
			await paint('hold');
			focusAfterRequestStatePaint(requestState, elements);
			await result;
			return;
		}
		turns = [...before, learnerTurn];
		await paint('new-turn');
		await applyRequestState(await result);
	}

	async function appendAssistantReply(reply: WireReply) {
		const turn = displayedAssistantTurn({
			text: reply.text,
			questionnaire: questionnaireFromReplyData(reply.data),
			submissionId: reply.submissionId,
			reveal: revealFromReply(reply.data),
			modelRoute: modelRouteLabel(reply.metadata),
			noLine: reply.metadata?.noLine === true,
			tools: liveTools,
		});
		liveTools.length = 0;
		quietToolIds.clear();
		if (turn) turns = [...turns, turn];
		dealReply = Boolean(turn);
		await paint('hold', liveTextShown ? 'live-edge' : 'start');
	}

	async function runRequestCommand(result: Promise<ChatRequestState>) {
		requestState = requests.state;
		applyRequestControls(requestState);
		if (requestState.kind === 'waiting' || requestState.kind === 'canceling') {
			await paint(requestState.kind === 'waiting' ? 'new-turn' : 'hold');
		}
		await applyRequestState(await result);
	}

	/** Reconnect after a send that failed with no id used to be a dead key: nothing could be read, so it said "still cannot
	 * tell" for ever, online or not, and only a reload helped (learner audit, 2026-12-14). It now does what the reload did:
	 * when the conversation answers, the transcript shows if the message arrived. Words that did not arrive go back to the
	 * composer. Nothing is sent again without the learner. */
	async function reconnect() {
		const lost = requests.state.kind === 'recovery' && !requests.state.admission ? requests.state.text : undefined;
		const online = lost !== undefined && await conversation.history().then(() => true, (error) => error instanceof ChatApiError);
		if (!online || !requests.releaseFailedSend()) return runRequestCommand(requests.recheck());
		const sent = turns.filter((turn) => turn.role === 'You').length;
		await restoreConversation();
		if (turns.filter((turn) => turn.role === 'You').length < sent && !input.value.trim()) {
			input.value = lost;
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
		if (!input.disabled) input.focus();
	}

	async function applyRequestState(state: ChatRequestState, moveFocus = true) {
		if (requests.state !== state) return;
		requestState = state;
		// The room's question changed while this page was open: show the one that an answer now goes to.
		if (state.kind === 'terminal' && state.code === 'opening_changed') { openingRefused = true; void loadOpening(); }
		// Another tab began this chat first. The page comes out, so Send again carries the words alone.
		if (state.kind === 'terminal' && state.code === 'page_too_late') tray.takeOut();
		// A refused send was never taken, so a reload keeps its words in the composer.
		if (state.kind === 'terminal' && state.outcome === 'not-admitted') draft.taken();
		if (state.kind === 'completed' || (state.kind === 'terminal' && state.outcome !== 'not-admitted')) {
			announceChatTurnSettled(conversation.id);
		}
		if (state.kind === 'completed') {
			requests.acknowledgeCompleted();
			requestState = requests.state;
			applyRequestControls(requestState);
			await appendAssistantReply(state.reply);
			if (moveFocus) focusAfterRequestStatePaint(requestState, elements);
			return;
		}
		if (state.kind === 'terminal' && isGuestTurnLimitError(state)) {
			if (lastSendTyped && !input.value) input.value = state.text;
			const last = turns.at(-1);
			if (last?.role === 'You' && last.text === state.text) turns = turns.slice(0, -1);
		}
		// Once the learner writes on, this step still says that its reply never finished.
		const asked = turns.at(-1);
		if (state.kind === 'terminal' && state.outcome !== 'not-admitted' && asked?.role === 'You') {
			turns = [...turns.slice(0, -1), { ...asked, stopped: state.outcome }];
		}
		applyRequestControls(state);
		await paint('hold');
		if (moveFocus) focusAfterRequestStatePaint(state, elements);
	}

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (dictation.stopForReview()) return;
		// Send takes the goal showing. It becomes the learner's own words first, so all that keeps typed words keeps it too.
		const goal = goalShown();
		if (goal && !elements.button.disabled) takeGoal(goal);
		const text = input.value.trim();
		if (!text || composerClosed()) return;
		// The tutor is told the screen showed the room's question, so nothing is sent before it has.
		if (mark && opening !== 'none' && typeof opening !== 'object' && turns.length === 0) return;
		await sendMessage(text, { kind: 'composer' });
	});

	async function restoreConversation() {
		if (!requests.canRestore) return;
		settledElsewhere = false;
		let unsettled: ReturnType<typeof unsettledSubmissionFromHistory> | undefined;
		requests.beginRestore();
		requestState = requests.state;
		applyRequestControls(requestState);
		try {
			let visible: DisplayedTurn[] = [];
			try {
				const history = await conversation.history({ onGuestTurns: (used) => { requests.guestTurnsUsed = used; } });
				unsettled = unsettledSubmissionFromHistory(history);
				// A stopped or failed latest reply comes back as the tab that saw it end shows it: the notice and Send again, not its words.
				const unfinished = unfinishedReplyFromHistory(history);
				const openSubmissionId = unsettled?.submissionId ?? unfinished?.submissionId;
				const restoredHistory = openSubmissionId
					? {
						...history,
						messages: history.messages.filter(
							(message) => message.submissionId !== openSubmissionId || message.role === 'user',
						),
					}
					: history;
				visible = visibleTurnsFromHistory(restoredHistory);
				if (unsettled) {
					liveReply = createLiveReply(unsettled.text, unsettled.cardHelp?.kind);
					requestState = requests.hydrate(unsettled.text, unsettled.submissionId);
				} else {
					const asked = visible.at(-1);
					const again = unfinished && asked?.role === 'You' ? { text: asked.text, error: unfinished } : undefined;
					if (again) lastSendTyped = !asked?.cardHelp && !asked?.learnerKind;
					requests.finishRestore(again);
					requestState = requests.state;
				}
			} catch (error) {
				requests.finishRestore();
				requestState = requests.state;
				if (!(error instanceof ChatApiError && error.status === 404)) {
					turns = [
						{
							role: 'Error',
							// The server's own words are written for the learner; the browser's ("Failed to fetch") are not.
							text: error instanceof ChatApiError ? error.message
								: 'This conversation could not load. Check your connection, then reload the page.',
						},
					];
					await paint('restore');
					return;
				}
			}
			turns = visible;
			tray.settle(conversation.id, visible.map((turn) => turn.pageId), visible.some((turn) => turn.role === 'Assistant'));
			draft.dropIfSent(visible.filter((turn) => turn.role === 'You').map((turn) => turn.text));
			await paint('restore');
		} finally {
			applyRequestControls(requestState);
			if (settledElsewhere) void restoreConversation();
		}
		if (unsettled) await applyRequestState(await requests.recheck(), false);
	}

	void restoreConversation();
	if (mark || options.library) void loadOpening();
	else opening = 'none';
	// Typing an answer keeps the question in view above the keyboard. On its card the page itself scrolls, and the browser brings the answer into view.
	input.addEventListener('focus', () => {
		const question = document.getElementById('room-opening-question');
		if (question && !turns.length && !onCard()) requestAnimationFrame(() => question.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' }));
	});
	return {
		conversationId: conversation.id,
		/** This conversation was begun at a room, so it opens on the room and Home is never shown for it. */
		opensOnRoom: Boolean(mark),
		hasConversation() {
			return turns.length > 0 || requestState.kind !== 'idle';
		},
		/** The tutor has replied here, so what the learner sent is saved and History lists it. An unsent draft, or a
		 * first send that was refused, is not there. */
		hasReply() {
			return turns.some((turn) => turn.role === 'Assistant');
		},
		/** A room begun from the library is on screen, answered or not. */
		showsRoom() {
			return Boolean(roomShown());
		},
		focusComposer() {
			input.focus();
		},
		dispose: unsentWork.dispose,
		/** What going Home would delete. It asks only about unsent work: the conversation itself stays in History. */
		startOverDescription() {
			const affected: string[] = [];
			if (input.value.trim()) affected.push('Your unsent text in this tab will be deleted.');
			if (hasCardWork()) affected.push('Your question-card work in this tab will be deleted.');
			const elsewhere = unsentWork.elsewhere();
			if (elsewhere === 'present') affected.push('Text you did not send in your other Socratink tabs will be deleted.');
			// A flag this old may be a tab the phone closed, so Home says it as an "if" (phone dogfood, 2026-12-17).
			if (elsewhere === 'unknown') affected.push('If another Socratink tab holds text you did not send, it will be deleted.');
			return affected.length ? affected.join(' ') : undefined;
		},
		/** Leaving deletes unsent work that is known to be there: red letters are for that, not for a "could". */
		leaveDeletesWork() {
			return Boolean(input.value.trim()) || hasCardWork() || unsentWork.elsewhere() === 'present';
		},
		startOver() {
			return startNewChatConversation(options.userId, () => {
				unsentWork.clearStale();
				dictation.cancel();
				cardDraft.clear();
				draft.clear();
			});
		},
		switchConversation(id: string) {
			return switchChatConversation(id, () => dictation.cancel());
		},
		/** A guest's work leaves this browser; the page loads again on a fresh Home. Throws when it could not. */
		forgetGuest() {
			return forgetGuest(options.userId, () => {
				dictation.cancel();
				cardDraft.clear();
				draft.clear();
			});
		},
	};
}

function isQuietToolStreamEvent(
	event: { type: string; toolName?: string; toolCallId?: string },
	quietToolIds: Set<string>,
): boolean {
	if (event.type === 'tool-input' && event.toolName === revealToolName) {
		if (event.toolCallId) quietToolIds.add(event.toolCallId);
		return true;
	}
	return Boolean(event.toolCallId && quietToolIds.has(event.toolCallId));
}

/** This page has shown a conversation, or found that there is none. */
let pageRead = false;

/** Home and a conversation keep the composer at different heights. Switching between them snaps the stage's
 * bottom, so a reopened room paints where it stays: the ease meant for a growing composer slid the conversation
 * up to 135px as a room reopened (phone recheck, 2026-12-12). */
function snapStageBottom() {
	document.body.classList.add('stage-snap');
	requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('stage-snap')));
}

function queryChatSurface() {
	const form = requireElement<HTMLFormElement>('#chat');
	const lockup = requireElement<HTMLButtonElement>('#home-trigger');
	return {
		form,
		input: requireElement<HTMLTextAreaElement>('#message'),
		messages: requireElement<HTMLOListElement>('#messages'),
		button: requireElement<HTMLButtonElement>('.composer-send button[type="submit"]', form),
		lockup,
		card: requireElement<HTMLElement>('.active-node'),
		heading: requireElement<HTMLElement>('#conversation-title'),
		activeTurn: requireElement<HTMLElement>('#active-turn'),
		trailToggle: requireElement<HTMLButtonElement>('#trail-toggle'),
		trailLabel: requireElement<HTMLElement>('#trail-toggle-label'),
		dictationToggle: requireElement<HTMLButtonElement>('#dictation-toggle'),
		dictationStatus: requireElement<HTMLElement>('#dictation-status'),
	};
}
