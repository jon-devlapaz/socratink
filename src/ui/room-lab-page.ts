import { appConfig } from '../config/app.config.ts';
import { doorOpen, labDay } from '../learning/room-lab-day.ts';
import type { DoorGrade, Gap, TeachCard, TeachReply } from '../learning/room-lab.ts';
import { requireElement } from './dom.ts';
import wordmark from './brand-wordmark.png';
import { tutorTurn } from './room-lab-turn.tsx';
import { readOrCreateSession } from './session.ts';
import { offerTutorPick, tutorField } from './tutor-pick.ts';
import { watchSystemAppearance } from './theme.ts';
import './transcript.css';
import './chat-markdown.css';
import './room-lab.css';

/** The room lab page (src/learning/room-lab.ts): a door test, then a tutor for what the door did not see, then
 * the door again on a later day. The learner's tries stay in this browser; the server stores nothing. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => requireElement<T>(`#${id}`);
const query = new URLSearchParams(location.search);
const mapId = query.get('map') ?? 'utilitarianism';
const roomId = query.get('room') ?? 'consequences';
/** The learner's calendar day, read each time it is used: a visit can run past midnight. */
const today = () => labDay(location.search);

type Answer = { answer: string; grade: DoorGrade };
type Try = { day: string; passed: boolean; gaps: Gap[] };
type Turn = { who: 'learner' | 'tutor'; text: string; cards?: TeachCard[] };
type State = { tries: Try[]; door?: Answer[]; teach?: { turns: Turn[]; worked: number[] } };
type Opened = { title: string; goal: string; topic: string; questions: string[] };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
	const node = document.createElement(tag);
	node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
};
/** What a tutor turn reads as in the session sent back to the tutor: its words, then what its cards showed. */
const turnText = (turn: Turn) => [turn.text, ...(turn.cards ?? []).map((card) => card.kind === 'question' ? `[Question card] ${card.text}`
	: `[Worked example card] ${card.title}: ${card.steps.join(' / ')}`)].filter(Boolean).join('\n');

async function start() {
	watchSystemAppearance();
	const user = await readOrCreateSession();
	if (!user) return location.replace('/login.html');
	offerTutorPick(user.tutorModels);
	$<HTMLImageElement>('wordmark').src = wordmark;
	const key = `socratink-room-lab-${mapId}-${roomId}-${user.userId}`;
	const path = `${appConfig.chatAgentPath}/${encodeURIComponent(`${user.userId}:room-lab`)}/room-lab`;
	const stage = $('stage');
	// Two places to write: the test paper's ruled answer, and the tutor's composer (the live room's own).
	const paper = { form: $<HTMLFormElement>('answer'), shell: $('answer'), input: $<HTMLTextAreaElement>('door-answer'), send: $<HTMLButtonElement>('hand-in') };
	const desk = { form: $<HTMLFormElement>('chat'), shell: $('desk-composer'), input: $<HTMLTextAreaElement>('message'), send: $<HTMLButtonElement>('send') };
	let mode: 'threshold' | 'paper' | 'desk' = 'threshold';
	const writing = () => mode === 'desk' ? desk : paper;
	const dontKnow = $<HTMLButtonElement>('dont-know');
	const status = $('status');
	let state: State = { tries: [] };
	try { state = { tries: [], ...(JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<State>) }; } catch { /* a fresh room */ }
	const save = () => { try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* private mode: lasts this visit */ } };
	let opened: Opened | undefined;
	let busy = false;
	let onSend: (text: string | undefined) => Promise<void> = async () => {};

	const call = async <T>(body: Record<string, unknown>): Promise<T | undefined> => fetch(path, { method: 'POST', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ map: mapId, room: roomId, tries: state.tries.length, ...tutorField(), ...body }),
	}).then((response) => response.ok ? response.json() as Promise<T> : undefined).catch(() => undefined);

	const show = (...nodes: HTMLElement[]) => {
		stage.replaceChildren(...nodes);
		stage.removeAttribute('data-in');
		void stage.offsetWidth;
		stage.setAttribute('data-in', '');
	};
	const compose = (on: boolean, options: { placeholder?: string; dontKnow?: boolean } = {}) => {
		const { shell, input } = writing();
		paper.shell.hidden = desk.shell.hidden = true;
		shell.hidden = !on;
		dontKnow.hidden = !options.dontKnow;
		input.placeholder = options.placeholder ?? 'Your answer';
		status.textContent = '';
		if (on) { input.value = ''; input.focus(); }
	};
	const next = (...buttons: HTMLButtonElement[]) => {
		$('next').replaceChildren(...buttons);
		$('next').hidden = buttons.length === 0;
		buttons.at(-1)?.focus();
	};
	const button = (label: string, primary: boolean, onClick: () => void) => {
		const node = el('button', `gauntlet-button${primary ? ' is-primary' : ''}`, label);
		node.type = 'button';
		node.addEventListener('click', onClick);
		return node;
	};
	const lock = (locked: boolean) => { busy = locked; for (const { input, send } of [paper, desk]) { input.readOnly = locked; send.disabled = locked; } dontKnow.disabled = locked; };
	const setState = (word: string, tone: 'door' | 'teach' | 'open' | 'shut') => { $('room-state').textContent = word; $('room-state').dataset.tone = tone; };
	/** The page is three places: the threshold (before and after a test), the test paper, and the tutor's desk. */
	const setMode = (next: typeof mode) => { mode = next; requireElement<HTMLElement>('main').dataset.mode = next; };
	const pips = (className: string, total: number, filled: number, label: string) => {
		const row = el('span', `room-lab-pips ${className}`);
		row.setAttribute('role', 'img');
		row.setAttribute('aria-label', label);
		row.append(...Array.from({ length: total }, (_, at) => el('span', at < filled ? 'is-filled' : '')));
		return row;
	};
	const stamp = (word: string) => { const mark = el('p', 'room-lab-stamp'); mark.append(el('span', '', word), el('span', 'room-lab-stamp-day', new Date(`${today()}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))); return mark; };

	function home() {
		compose(false);
		const last = state.tries.at(-1);
		if (last?.passed) return passed();
		if (state.door) return door();
		if (last && !doorOpen(state.tries, today())) return shut(last);
		setState('The door', 'door');
		setMode('threshold');
		const returning = state.tries.length > 0;
		show(el('p', 'gauntlet-who', returning ? 'A NEW DAY' : 'THE DOOR'),
			el('h1', 'gauntlet-q', returning ? `The door to ${opened!.title} is open for a new try.` : `To enter ${opened!.title}, show you can ${opened!.goal}.`),
			el('p', 'gauntlet-small', `${opened!.questions.length} written questions${state.tries.length === 1 ? ' you have not seen' : state.tries.length > 1 ? ' from an earlier try (this room has two sets)' : ''}. Answer from what you know. No hints and no teaching at the door. Show every idea and the room opens. Miss one, and a tutor works it with you. The door then opens again tomorrow.`));
		next(button('Step up to the door', true, () => { state.door = []; save(); door(); }));
	}

	function door() {
		const at = state.door!.length;
		if (at >= opened!.questions.length) return void verdict();
		setState(`Door · ${at + 1} of ${opened!.questions.length}`, 'door');
		next();
		setMode('paper');
		const head = el('div', 'room-lab-paper-head');
		head.append(el('span', '', `Entry test · ${opened!.title}`), pips('is-ink', opened!.questions.length, at + 1, `Question ${at + 1} of ${opened!.questions.length}`));
		show(head, el('p', 'room-lab-paper-n', `Question ${at + 1}`), el('p', 'room-lab-card-q room-lab-paper-q', opened!.questions[at]!));
		compose(true, { dontKnow: true });
		onSend = async (text) => {
			status.textContent = 'Recording…';
			const reply = await call<{ grade?: DoorGrade }>({ action: 'door', index: at, ...(text === undefined ? { dontKnow: true } : { answer: text }) });
			if (!reply?.grade) { status.textContent = 'This answer could not be recorded. Send it again.'; return; }
			state.door!.push({ answer: text ?? '', grade: reply.grade });
			save();
			door();
		};
	}

	let judging = false;
	async function verdict() {
		// One verdict a try: a second press while the first is read must not record a second try.
		if (judging || !state.door) return;
		judging = true;
		try { await judge(); } finally { judging = false; }
	}
	async function judge() {
		compose(false);
		setMode('threshold');
		show(el('p', 'gauntlet-small gauntlet-checking', 'Reading your answers…'));
		const result = await call<{ passed: boolean; gaps: Gap[] }>({ action: 'verdict', answers: state.door });
		if (!result) { show(el('p', 'gauntlet-small', 'The door could not read your answers.')); return next(button('Try again', true, () => void verdict())); }
		state.tries.push({ day: today(), passed: result.passed, gaps: result.gaps });
		delete state.door;
		if (!result.passed) state.teach = { turns: [], worked: [] };
		save();
		home();
	}

	function passed() {
		setState('Door passed', 'open');
		setMode('threshold');
		show(stamp('Through'), el('h1', 'gauntlet-q', `You are through the door to ${opened!.title}.`),
			el('p', 'gauntlet-small', 'You showed every idea on your own, with no help. Next for this room is the gauntlet: explain it to five listeners to clear it. The gauntlet is not joined to this prototype yet.'));
		next();
	}

	function shut(last: Try) {
		setState('Door opens tomorrow', 'shut');
		const missed = [...new Set(last.gaps.map((gap) => gap.prompt))];
		const list = el('ul', 'room-lab-missed');
		list.append(...missed.map((prompt) => el('li', '', prompt)));
		const teach = state.teach ?? { turns: [], worked: [] };
		const done = teach.worked.length >= last.gaps.length;
		setMode('threshold');
		show(stamp('Not through'), el('h1', 'gauntlet-q', 'Not through today.'),
			el('p', 'gauntlet-small', missed.length === 1 ? 'The door did not see every idea in this answer:' : 'The door did not see every idea in these answers:'), list,
			el('p', 'gauntlet-small', done ? `You have worked every gap with the tutor today. The door opens again tomorrow, ${state.tries.length === 1 ? 'on new questions' : 'on the room’s other set of questions'}. Other rooms stay open.`
				: `A tutor will work these with you now. The door opens again tomorrow, ${state.tries.length === 1 ? 'on new questions' : 'on the room’s other set of questions'}. Other rooms stay open.`));
		next(button(teach.turns.length === 0 ? 'Go to the tutor' : done ? 'Read the session again' : 'Back to the tutor', true, () => void teachView(last)));
	}

	/** A tutor turn as the live room writes one: its words, a worked example as a numbered list, and its question last,
	 * where the room's Markdown sets it on the question card. */
	const tutorWords = (turn: Turn) => {
		const cards = turn.cards ?? [];
		const examples = cards.flatMap((card) => card.kind === 'question' ? [] : [`**Worked example: ${card.title}**\n\n${card.steps.map((step, at) => `${at + 1}. ${step}`).join('\n')}`]);
		const questions = cards.flatMap((card) => card.kind === 'question' ? [card.text] : []);
		return [turn.text, ...examples, ...questions].filter(Boolean).join('\n\n');
	};
	function turnNode(turn: Turn, active: boolean, dealt: boolean) {
		if (turn.who === 'tutor') return tutorTurn(tutorWords(turn), active, dealt);
		const node = el('div', 'turn you');
		node.append(el('p', '', turn.text));
		return node;
	}

	async function teachView(last: Try) {
		const teach = state.teach ??= { turns: [], worked: [] };
		next();
		setMode('desk');
		const gaps = el('p', 'room-lab-gaps');
		const log = el('div', 'room-lab-log');
		let painted = teach.turns.length;
		let shownWorked = teach.worked.length;
		const paint = () => {
			const left = last.gaps.length - teach.worked.length;
			setState(left === 0 ? 'Gaps worked' : 'With the tutor', 'teach');
			gaps.replaceChildren(pips('is-help', last.gaps.length, teach.worked.length, `${teach.worked.length} of ${last.gaps.length} gaps worked`),
				el('span', '', left === 0 ? `All ${last.gaps.length} gaps worked today. This does not open the door: tomorrow's test does.`
					: `${last.gaps.length} ${last.gaps.length === 1 ? 'gap' : 'gaps'} from the door · ${teach.worked.length} worked. Nothing here is graded.`));
			// The last tutor turn is the active one, as in the live room: its question sits on the card (#active-turn).
			const lastTutor = teach.turns.at(-1)?.who === 'tutor' ? teach.turns.length - 1 : -1;
			const active = el('div', '');
			active.id = 'active-turn';
			if (lastTutor >= 0) active.append(turnNode(teach.turns[lastTutor]!, true, lastTutor >= painted));
			log.replaceChildren(...teach.turns.filter((_, at) => at !== lastTutor).map((turn) => turnNode(turn, false, false)), ...(lastTutor >= 0 ? [active] : []));
			if (teach.worked.length > shownWorked) { gaps.removeAttribute('data-bump'); void gaps.offsetWidth; gaps.dataset.bump = ''; }
			// A tutor reply is read from its first line, so it scrolls to its start; the learner's own words to their end.
			log.lastElementChild?.scrollIntoView({ block: lastTutor >= painted ? 'start' : 'end' });
			painted = teach.turns.length;
			shownWorked = teach.worked.length;
		};
		show(gaps, log);
		paint();
		const ask = async () => {
			lock(true);
			const waiting = el('div', 'turn pending gauntlet-checking');
			waiting.setAttribute('role', 'status');
			const label = el('p', 'thinking-label', 'Thinking');
			label.prepend(el('span', 'thinking-dots', '•••'));
			waiting.append(label);
			log.append(waiting);
			waiting.scrollIntoView({ block: 'end' });
			const reply = await call<{ reply?: TeachReply }>({ action: 'teach', gaps: last.gaps, worked: teach.worked,
				turns: teach.turns.map((turn) => ({ who: turn.who, text: turnText(turn) })) });
			lock(false);
			if (!reply?.reply) {
				waiting.className = 'turn error';
				waiting.replaceChildren(el('p', '', 'The tutor could not reply.'));
				return next(button('Try again', true, () => { next(); void ask(); }));
			}
			teach.turns.push({ who: 'tutor', text: reply.reply.text, cards: reply.reply.cards });
			teach.worked = reply.reply.worked;
			save();
			paint();
			compose(true, { placeholder: 'Your reply' });
			if (teach.worked.length >= last.gaps.length) next(button('Done for today', false, home));
		};
		onSend = async (text) => {
			if (text === undefined) return;
			teach.turns.push({ who: 'learner', text });
			save();
			paint();
			desk.input.value = '';
			await ask();
		};
		if (teach.turns.at(-1)?.who === 'tutor') compose(true, { placeholder: 'Your reply' });
		else await ask();
	}

	const submit = async (text: string | undefined) => {
		if (busy || (text !== undefined && !text)) return;
		lock(true);
		await onSend(text).finally(() => lock(false));
	};
	for (const { form, input } of [paper, desk]) {
		form.addEventListener('submit', (event) => { event.preventDefault(); void submit(input.value.trim()); });
		// As in the live room: Enter starts a new line, and ⌘ or Ctrl with Enter sends.
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
		});
	}
	dontKnow.addEventListener('click', () => void submit(undefined));
	$('reset').addEventListener('click', () => { state = { tries: [] }; save(); void open(); });

	async function open() {
		opened = await call<Opened>({ action: 'open' });
		if (!opened) { show(el('p', 'gauntlet-small', 'This room could not be opened.')); return; }
		$('room-title').textContent = opened.title;
		document.title = `${opened.title} · Socratink`;
		home();
	}
	await open();
}

void start();
