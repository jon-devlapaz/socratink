import { randomId } from './client/random-id.ts';
import { appConfig } from '../config/app.config.ts';
import { curatedHomeId } from '../learning/placement-view.ts';
import { doorOpen, labDay } from '../learning/room-lab-day.ts';
import type { LabView, StoredTurn } from '../learning/room-lab.ts';
import { requireElement } from './dom.ts';
import wordmark from './brand-wordmark.png';
import { tutorTurn } from './room-lab-turn.tsx';
import { readOrCreateSession, readSession } from './session.ts';
import { offerTutorPick, tutorField } from './tutor-pick.ts';
import { watchSystemAppearance } from './theme.ts';
import './transcript.css';
import './chat-markdown.css';
import './room-lab.css';

/** The room lab page (src/learning/room-lab.ts): a door test, then a tutor for what the door did not see, then
 * the door again on a later day. The server holds the learner's tries (room-lab-store.ts); the page shows what it sends back. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => requireElement<T>(`#${id}`);
const query = new URLSearchParams(location.search);
const mapId = query.get('map') ?? 'utilitarianism';
const roomId = query.get('room') ?? 'consequences';
/** The learner's calendar day, read each time it is used: a visit can run past midnight. */
const requestedDay = () => labDay(location.search);

/** What the server holds for this learner and room, as it lets the page see it. The page keeps nothing itself. */
type State = LabView & { today: string; standIn?: boolean; counts?: boolean; passedElsewhere?: boolean; alreadyAnswered?: boolean };
type Try = State['tries'][number];
type Turn = StoredTurn;

const dontKnowWords = 'I don’t know yet';
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
	const node = document.createElement(tag);
	node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
};
async function start() {
	watchSystemAppearance();
	const user = await readOrCreateSession();
	if (!user) return location.replace('/login.html');
	const learner = user.userId;
	const from = new URLSearchParams(location.hash.slice(1)).get('from');
	$<HTMLAnchorElement>('back-map').href = `/#${new URLSearchParams({ map: from || curatedHomeId(user.userId, mapId), room: roomId })}`;
	offerTutorPick(user.tutorModels);
	$<HTMLImageElement>('wordmark').src = wordmark;
	const path = `${appConfig.chatAgentPath}/${encodeURIComponent(`${user.userId}:room-lab`)}/room-lab`;
	const stage = $('stage');
	// Two places to write: the test paper's ruled answer, and the tutor's composer (the live room's own).
	const paper = { form: $<HTMLFormElement>('answer'), shell: $('answer'), keys: $('paper-keys'), input: $<HTMLTextAreaElement>('door-answer'), send: $<HTMLButtonElement>('hand-in') };
	const desk = { form: $<HTMLFormElement>('chat'), shell: $('desk-composer'), keys: $('desk-composer'), input: $<HTMLTextAreaElement>('message'), send: $<HTMLButtonElement>('send') };
	let mode: 'threshold' | 'paper' | 'desk' = 'threshold';
	const writing = () => mode === 'desk' ? desk : paper;
	const dontKnow = $<HTMLButtonElement>('dont-know');
	const status = $('status');
	let state: State = { title: '', goal: '', topic: '', count: 0, tries: [], today: requestedDay() };
	/** Every reply from the server is the whole room as it now stands. False when the reply is not one. */
	const take = (reply: Partial<State> | undefined): reply is State => { if (!reply || !Array.isArray(reply.tries)) return false; state = reply as State; return true; };
	let busy = false;
	let onSend: (text: string | undefined) => Promise<void> = async () => {};
	let onDeskWords: (text: string) => void = () => {};
	let deskWords: () => string | null = () => null;

	const call = async (body: Record<string, unknown>): Promise<(Partial<State> & { error?: { message: string } }) | undefined> => fetch(path, { method: 'POST', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ map: mapId, room: roomId, from: from || undefined, day: requestedDay(), ...tutorField(), ...body }),
	}).then((response) => {
		// Refused: this browser may hold someone else's session by now.
		if (response.status === 403) void checkLearner();
		return response.ok || response.status === 400 ? response.json() : undefined;
	}).catch(() => undefined);

	/** Someone else can sign in from another tab while this page is open. Coming back to it, the page asks who is signed in, and
	 * shows itself only to the learner it was opened for. Hidden, it keeps their unsent words until they are back. Until the
	 * answer comes nothing can be written or sent, so no words are ever in doubt. A tab that was out of sight
	 * shows nothing until then; a window that only lost the focus was in sight all along, so it hides only if the answer is late. */
	const main = requireElement<HTMLElement>('main');
	let asked = 0;
	let hideLate: number | undefined;
	const checking = () => hideLate !== undefined;
	/** Why the page is hidden, and the one key that helps. The two links open their own tab, since leaving this one would lose the words. */
	const reasons = {
		'look-again': 'Socratink can’t tell who is signed in, so this page is hidden. Check your connection.',
		'open-mine': 'This page was opened from another account, so it is hidden. Anything unsent here waits for its writer.',
		'sign-back-in': 'You’re signed out, so this page is hidden. Sign in, then come back here to go on.',
	};
	let writingAt: Element | null = null;
	const unseen = () => main.hidden || main.classList.contains('is-away');
	const leave = () => { if (!unseen()) writingAt = document.activeElement; };
	/** Moves the focus. A hidden page cannot hold it, so there it is the place to come back to. */
	const focusOn = (node: HTMLElement | null | undefined, options?: FocusOptions) => { if (unseen()) writingAt = node ?? null; else node?.focus(options); };
	const hide = (key: keyof typeof reasons) => {
		leave();
		main.hidden = true;
		$('unsure').hidden = false;
		$('unsure-why').textContent = reasons[key];
		for (const id of Object.keys(reasons)) $(id).hidden = id !== key;
	};
	const unhide = () => {
		if (!unseen() || document.visibilityState !== 'visible') return;
		const kept = !main.hidden;
		main.hidden = false;
		main.classList.remove('is-away');
		$('unsure').hidden = true;
		if (writingAt instanceof HTMLElement) writingAt.focus({ preventScroll: kept });
	};
	const checkLearner = async () => {
		if (document.visibilityState !== 'visible') return;
		const ask = ++asked;
		// One second from the first check without an answer. Coming back again does not start it over.
		hideLate ??= window.setTimeout(() => { if (!main.hidden) hide('look-again'); }, 1000);
		lock(busy);
		const held = await readSession();
		if (ask !== asked) return;
		if (held === undefined) return hide('look-again');
		// A guest who signs in to their account is the same person: the account lists the guest's id.
		if (held?.userId !== user.userId && !held?.aliases.includes(user.userId)) return hide(held ? 'open-mine' : 'sign-back-in');
		clearTimeout(hideLate);
		hideLate = undefined;
		unhide();
		lock(busy);
	};
	/** Also run as the tab goes away, so its first picture on the way back holds no one's words. */
	const cameBack = () => { leave(); main.classList.add('is-away'); void checkLearner(); };
	addEventListener('focus', () => void checkLearner());
	// Only a page the browser had kept: a first load ends with this event too, when the learner may already be writing.
	addEventListener('pageshow', (event) => {
		if (!event.persisted) return;
		// A later page of this tab sent or changed these words, so the old ones must not come back as unsent.
		if (deskWords() !== atLeave) return location.reload();
		cameBack();
	});
	let atLeave: string | null = null;
	addEventListener('pagehide', () => { atLeave = deskWords(); });
	document.addEventListener('visibilitychange', cameBack);
	// Only to bring a hidden page back: a check in the middle of a sentence would lock the box for nothing.
	addEventListener('online', () => { if (main.hidden) void checkLearner(); });
	// This room, without the address after #, which names the last learner's map.
	$<HTMLAnchorElement>('open-mine').href = location.pathname + location.search;
	const lookAgain = $<HTMLButtonElement>('look-again');
	lookAgain.addEventListener('click', () => void checkLearner());
	lookAgain.disabled = false;

	const sheet = $('sheet');
	/** A key press turns the sheet at once: motion there only slows the writer down. */
	let byKey = false;
	addEventListener('keydown', () => { byKey = true; }, true);
	addEventListener('pointerdown', () => { byKey = false; }, true);
	/** The sheet just finished is lifted off, and the next one is already lying under it. Only a copy moves: it is out of the
	 * layout and out of reach from the first frame, so the new sheet can be read and written on at once. */
	const turnSheet = () => {
		scrollTo(0, 0);
		if (byKey || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const top = sheet.cloneNode(true) as HTMLElement;
		const written = top.querySelector('textarea');
		if (written) written.value = paper.input.value;
		for (const node of [top, ...top.querySelectorAll('[id]')]) node.removeAttribute('id');
		top.classList.add('is-lifted');
		top.inert = true;
		top.setAttribute('aria-hidden', 'true');
		Object.assign(top.style, { top: `${sheet.offsetTop}px`, left: `${sheet.offsetLeft}px`, width: `${sheet.offsetWidth}px`, height: `${sheet.offsetHeight}px` });
		main.append(top);
		top.addEventListener('animationend', (event) => { if (event.target === top) top.remove(); });
	};
	const show = (...nodes: HTMLElement[]) => {
		stage.replaceChildren(...nodes);
		stage.removeAttribute('data-in');
		void stage.offsetWidth;
		stage.setAttribute('data-in', '');
	};
	const compose = (on: boolean, options: { placeholder?: string; words?: string } = {}) => {
		const { shell, keys, input } = writing();
		for (const place of [paper, desk]) place.shell.hidden = place.keys.hidden = true;
		shell.hidden = keys.hidden = !on;
		input.placeholder = options.placeholder ?? 'Write your answer';
		if (!on) return;
		input.value = options.words ?? '';
		written();
		hint();
		settle();
	};
	/** Focus rests where the next key press is safe, never on Hand in: an answer at the door is final. On a phone the keyboard
	 * would cover the question before it is read, so the question gets the focus there. */
	const settle = () => {
		if (mode === 'paper' && !matchMedia('(pointer: fine)').matches) focusOn(stage.querySelector<HTMLElement>('h1'), { preventScroll: true });
		else focusOn(writing().input);
	};
	const onScreen = (node: HTMLElement) => { const { top, bottom } = node.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; };
	const next = (...buttons: HTMLElement[]) => {
		$('next').replaceChildren(...buttons);
		$('next').hidden = buttons.length === 0;
		const key = buttons.at(-1);
		if (!key || mode === 'desk') return key && focusOn(key);
		// A result is read from its start. A key below the screen waits its turn, so Enter never presses what is not seen.
		scrollTo(0, 0);
		focusOn(onScreen(key) ? key : stage.querySelector<HTMLElement>('h1') ?? key, { preventScroll: true });
	};
	const button = (label: string, primary: boolean, onClick: () => void) => {
		const node = el('button', `gauntlet-button${primary ? ' is-primary' : ''}`, label);
		node.type = 'button';
		node.addEventListener('click', onClick);
		return node;
	};
	/** The boxes are locked while a send is on its way, and while the page asks who is signed in. */
	let again: HTMLButtonElement | undefined;
	const lock = (sending: boolean) => {
		busy = sending;
		const locked = busy || checking();
		for (const { input, send } of [paper, desk]) { input.readOnly = locked; send.disabled = locked; }
		dontKnow.disabled = locked;
		if (again) again.disabled = locked;
		written();
	};
	/** An answer kept in this tab until it is handed in, so a reload or a phone that drops the page loses no words. */
	const draftKey = () => `socratink-door-draft:${user.userId}:${mapId}:${roomId}:${state.tries.length}:${state.door}`;
	const keptDraft = () => { try { return sessionStorage.getItem(draftKey()) ?? ''; } catch { return ''; } };
	const keepDraft = (words: string) => { try { if (words) sessionStorage.setItem(draftKey(), words); else sessionStorage.removeItem(draftKey()); } catch { /* Private mode: the words stay on the sheet. */ } };
	/** The paper follows its words: the lines run on under a long answer, an empty sheet cannot be handed in, and "I don’t know
	 * yet" is an answer the learner can still take back, because at the door it counts as one. */
	const written = () => {
		const { input, send } = paper;
		const words = input.value.trim();
		input.style.minHeight = '';
		if (input.scrollHeight > input.clientHeight) input.style.minHeight = `${input.scrollHeight}px`;
		send.disabled = busy || checking() || !words;
		dontKnow.classList.toggle('is-away', words !== '');
	};
	const edited = () => { keepDraft(paper.input.value); written(); hint(); };
	const hint = () => { status.textContent = paper.input.value.trim() === dontKnowWords ? 'This counts as your answer. The tutor helps with it after.' : ''; };
	const setState = (word: string, tone: 'door' | 'teach' | 'open' | 'shut') => { $('room-state').textContent = word; $('room-state').dataset.tone = tone; };
	/** The page is three places: the threshold (before and after a test), the test paper, and the tutor's desk. */
	const setMode = (next: typeof mode) => {
		mode = next;
		main.dataset.mode = next;
		// What a try counts for is said before it starts and after it ends, not while the learner thinks.
		$('door-credit').hidden = next !== 'threshold';
	};
	const pips = (className: string, total: number, filled: number, label?: string) => {
		const row = el('span', `room-lab-pips ${className}`);
		if (label) { row.setAttribute('role', 'img'); row.setAttribute('aria-label', label); } else row.setAttribute('aria-hidden', 'true');
		row.append(...Array.from({ length: total }, (_, at) => el('span', at < filled ? 'is-filled' : '')));
		return row;
	};
	const heading = (text: string, className = '') => { const node = el('h1', `room-lab-q ${className}`.trim(), text); node.tabIndex = -1; return node; };
	const stamp = (word: string) => { const mark = el('p', 'room-lab-stamp'); mark.append(el('span', '', word), el('span', 'room-lab-stamp-day', new Date(`${state.tries.at(-1)!.day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))); return mark; };

	function home() {
		compose(false);
		$('door-credit').textContent = state.standIn ? 'Preview only. Passing does not count as a map check or clear the room.'
			: state.passedElsewhere ? 'You passed on another map. This try added no answers here.'
			: !state.counts ? 'This try does not count on a saved map.'
			: 'Gate answers count on your map. To clear this room, you need right answers at least 20 hours apart.';
		const last = state.tries.at(-1);
		if (last?.passed) return passed();
		if (state.door !== undefined) return door();
		if (last && !doorOpen(state.tries, state.today)) return shut(last);
		setState('The gate', 'door');
		setMode('threshold');
		const returning = state.tries.length > 0;
		sheet.dataset.under = String(state.count);
		show(heading(`${returning ? 'A new day. ' : ''}Can you ${state.goal.charAt(0).toLowerCase()}${state.goal.slice(1)}?`),
			el('p', 'room-lab-lead', `${state.count} ${returning && state.tries.length === 1 ? 'new ' : ''}questions${state.tries.length > 1 ? ' from an earlier try, since this room has two sets' : ''}. Answer from what you know. There are no hints, each answer is final once you hand it in, and the result comes after the last one.`),
			el('p', 'room-lab-lead', 'To pass, show every idea. If one is missing, the tutor works on it with you, and the gate opens again tomorrow.'));
		next(button('Start', true, async () => {
			if (busy) return;
			lock(true);
			const stepped = take(await call({ action: 'step' }));
			lock(false);
			stage.querySelector('.room-lab-status')?.remove();
			if (!stepped) return void stage.append(el('p', 'room-lab-status', 'The gate could not be opened. Check your connection, then press Start again.'));
			turnSheet();
			home();
		}));
	}

	function door() {
		const at = state.door!;
		const questions = state.questions ?? [];
		const last = at === questions.length - 1;
		setState(`${at + 1} of ${questions.length}`, 'door');
		$('room-state').prepend(pips('is-ink', questions.length, at + 1));
		next();
		setMode('paper');
		sheet.dataset.under = String(questions.length - at - 1);
		show(heading(questions[at] ?? '', 'room-lab-card-q'));
		compose(true, { words: keptDraft() });
		onSend = async (text) => {
			status.textContent = last ? 'Reading your answers…' : 'Reading your answer…';
			const forgetDraft = draftKey();
			// The server marks the answer and keeps it; the last answer of a try comes back with the verdict.
			const reply = await call({ action: 'door', attempt: state.tries.length, question: at, ...(text === undefined ? { dontKnow: true } : { answer: text }) });
			if (!take(reply)) { status.textContent = reply?.error?.message ?? 'This answer could not be recorded. Send it again.'; return; }
			const draft = paper.input.value;
			try { sessionStorage.removeItem(forgetDraft); } catch { /* Nothing was kept. */ }
			turnSheet();
			home();
			if (reply.alreadyAnswered) {
				// Keep the draft out of the new question's form, even if the other tab finished the paper.
				const notice = el('p', 'gauntlet-small', `Question ${at + 1} was already answered in another tab.`);
				if (draft) {
					const label = el('label', 'gauntlet-answer gauntlet-small', 'Unsent answer');
					const unsent = el('textarea', '');
					unsent.value = draft;
					label.append(unsent);
					stage.prepend(label);
				}
				stage.prepend(notice);
			}
		};
	}

	function passed() {
		setState('Gate passed', 'open');
		setMode('threshold');
		sheet.dataset.under = '0';
		show(stamp('Through'), heading('You showed every idea.'),
			el('p', 'room-lab-lead', 'Passing the gate alone does not clear the room.'));
		const map = el('a', 'gauntlet-button is-primary', 'See your map');
		map.href = $<HTMLAnchorElement>('back-map').href;
		next(map);
	}

	function shut(last: Try) {
		setState('Gate opens tomorrow', 'shut');
		// One row for each missed question: its first sentence, the learner's own words, and how many ideas the door did not
		// see in them. The ideas themselves stay with the tutor.
		const missed = [...new Set(last.gaps.map((gap) => gap.prompt))];
		const list = el('ul', 'room-lab-missed');
		list.append(...missed.map((prompt) => {
			const gaps = last.gaps.filter((gap) => gap.prompt === prompt);
			const words = gaps[0]?.answer;
			const row = el('li', '');
			row.append(el('span', '', prompt.match(/^.*?[.?!](?=\s)/)?.[0] ?? prompt), el('span', 'room-lab-missed-words', words || 'You said you didn’t know yet.'),
				el('span', 'room-lab-missed-n', `${gaps.length} ${gaps.length === 1 ? 'idea' : 'ideas'} not seen`));
			return row;
		}));
		const teach = state.teach ?? { turns: [], worked: [] };
		const left = last.gaps.length - teach.worked.length;
		const done = left <= 0;
		setMode('threshold');
		sheet.dataset.under = '0';
		show(stamp('Not through'), heading(done ? 'You worked on every missing idea.' : `${left} ${left === 1 ? 'idea' : 'ideas'} to work on.`), list,
			el('p', 'room-lab-lead', `${done ? 'That was with the tutor, so it does not open the gate.' : 'The tutor can work on these with you now.'} The gate opens again tomorrow with the other set of questions.`));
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
		// What the server holds, plus a message of the learner's that is on its way there.
		let sending: { text: string; id: string } | undefined;
		const held = () => state.teach ?? { turns: [], worked: [] };
		const attempt = state.tries.length;
		const kept = (id: string | undefined) => id !== undefined && held().turns.some((turn) => turn.id === id);
		const turns = () => sending === undefined || kept(sending.id) ? held().turns : [...held().turns, { who: 'learner' as const, ...sending }];
		// Words the server does not have yet stay in this tab, for this session only. They get their id when they are sent, and
		// lose it when they change, so a copied tab that finishes them another way sends a message of its own.
		const deskKey = `socratink-desk-draft:${learner}:${mapId}:${roomId}:${attempt}`;
		const keepWords = (words: { text: string; id?: string } | undefined) => { try { if (words?.text) sessionStorage.setItem(deskKey, JSON.stringify(words)); else sessionStorage.removeItem(deskKey); } catch { /* Private mode: the words stay in the box. */ } };
		const unsent = (): { text: string; id?: string } | undefined => {
			try {
				const { text, id } = JSON.parse(sessionStorage.getItem(deskKey) ?? '{}') as { text?: unknown; id?: unknown };
				if (typeof text !== 'string') return undefined;
				if (typeof id !== 'string') return { text };
				return kept(id) ? undefined : { text, id };
			} catch { return undefined; }
		};
		onDeskWords = (text) => keepWords({ text });
		deskWords = () => { try { return sessionStorage.getItem(deskKey); } catch { return null; } };
		next();
		setMode('desk');
		const gaps = el('p', 'room-lab-gaps');
		const log = el('div', 'room-lab-log');
		let painted = turns().length;
		let shownWorked = held().worked.length;
		const paint = () => {
			const all = turns();
			const { worked } = held();
			const left = last.gaps.length - worked.length;
			setState(left === 0 ? 'Gaps worked' : 'With the tutor', 'teach');
			gaps.replaceChildren(pips('is-help', last.gaps.length, worked.length, `${worked.length} of ${last.gaps.length} gaps worked`),
				el('span', '', left === 0 ? `${last.gaps.length === 1 ? 'The gap is' : `All ${last.gaps.length} gaps are`} worked today. This does not open the gate: tomorrow's test does.`
					: `${last.gaps.length} ${last.gaps.length === 1 ? 'gap' : 'gaps'} from the gate · ${worked.length} worked. Nothing here is graded.`));
			// The last tutor turn is the active one, as in the live room: its question sits on the card (#active-turn).
			const lastTutor = all.at(-1)?.who === 'tutor' ? all.length - 1 : -1;
			const active = el('div', '');
			active.id = 'active-turn';
			active.tabIndex = -1;
			if (lastTutor >= 0) active.append(turnNode(all[lastTutor]!, true, lastTutor >= painted));
			log.replaceChildren(...all.filter((_, at) => at !== lastTutor).map((turn) => turnNode(turn, false, false)), ...(lastTutor >= 0 ? [active] : []));
			if (worked.length > shownWorked) { gaps.removeAttribute('data-bump'); void gaps.offsetWidth; gaps.dataset.bump = ''; }
			// A tutor reply is read from its first line, so it scrolls to its start; the learner's own words to their end.
			log.lastElementChild?.scrollIntoView({ block: lastTutor >= 0 ? 'start' : 'end' });
			painted = all.length;
			shownWorked = worked.length;
		};
		/** The learner's turn: the page rests at the start of the tutor's reply, and the focus on the box or key under it, or on
		 * the reply itself while those are below the screen. */
		const yourTurn = () => {
			compose(true, { placeholder: 'Your reply', words: unsent()?.text });
			const done = held().worked.length >= last.gaps.length ? button('Done for today', false, home) : undefined;
			if (done) next(done);
			paint();
			const rest = done ?? desk.input;
			focusOn(onScreen(rest) ? rest : $('active-turn'), { preventScroll: true });
		};
		show(gaps, log);
		paint();
		// A session that is only starting has no words waiting, also when a preview was started over.
		if (held().turns.length === 0) keepWords(undefined);
		const ask = async () => {
			lock(true);
			const waiting = el('div', 'turn pending gauntlet-checking');
			waiting.setAttribute('role', 'status');
			const label = el('p', 'thinking-label', 'Thinking');
			label.prepend(el('span', 'thinking-dots', '•••'));
			waiting.append(label);
			log.querySelector('.turn.error')?.remove();
			log.append(waiting);
			waiting.scrollIntoView({ block: 'end' });
			const reply = await call({ action: 'teach', attempt, ...sending });
			const answered = take(reply);
			lock(false);
			// The server did not keep the message: refused, or another tab wrote first. The words go back in the box to send again.
			const refused = sending === undefined ? undefined : reply?.error?.message
				?? (answered && !kept(sending?.id) ? 'Another tab wrote here first. Your words are still in the box.' : undefined);
			if (answered && (!state.teach || state.door !== undefined || state.tries.length !== attempt)) {
				if (sending === undefined) return home();
				// A later try has begun, so there is no session to send this to. It stays on the page, never in a box that sends.
				waiting.className = 'turn error';
				waiting.replaceChildren(el('p', '', 'This session has ended, so your last message can’t be answered here.'));
				compose(false);
				return next(button('Back to the room', true, home));
			}
			if (refused) {
				const words = sending?.text;
				sending = undefined;
				paint();
				waiting.className = 'turn error';
				waiting.replaceChildren(el('p', '', refused));
				log.append(waiting);
				return compose(true, { placeholder: 'Your reply', words });
			}
			if (!answered) {
				waiting.className = 'turn error';
				waiting.replaceChildren(el('p', '', 'The tutor could not reply.'));
				// The box is put away until the tutor answers, so a new message is never taken for the one it already has.
				compose(false);
				again = button('Try again', true, () => { again = undefined; next(); void ask(); });
				next(again);
				return lock(false);
			}
			if (sending) keepWords(undefined);
			sending = undefined;
			yourTurn();
		};
		onSend = async (text) => {
			if (text === undefined) return;
			const before = unsent();
			sending = { text, id: before?.id !== undefined && before.text === text ? before.id : randomId() };
			keepWords(sending);
			paint();
			desk.input.value = '';
			await ask();
		};
		if (held().turns.at(-1)?.who === 'tutor') yourTurn();
		else await ask();
	}

	const submit = async (text: string | undefined) => {
		if (busy || checking() || (text !== undefined && !text)) return;
		lock(true);
		await onSend(text).finally(() => lock(false));
	};
	for (const { form, input } of [paper, desk]) {
		form.addEventListener('submit', (event) => { event.preventDefault(); const words = input.value.trim(); void submit(input === paper.input && words === dontKnowWords ? undefined : words); });
		// As in the live room: Enter starts a new line, and ⌘ or Ctrl with Enter sends.
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
		});
	}
	paper.input.addEventListener('input', edited);
	desk.input.addEventListener('input', () => onDeskWords(desk.input.value));
	dontKnow.addEventListener('click', () => { paper.input.value = dontKnowWords; edited(); settle(); });
	$('reset').addEventListener('click', async () => { if (take(await call({ action: 'reset' }))) home(); });

	$('reset').hidden = true;
	if (!take(await call({ action: 'open' }))) {
		// On the live site the room is for signed-in learners, so their tries are kept with their account.
		if (user.kind === 'guest') {
			const link = el('a', 'gauntlet-button is-primary', 'Sign in');
			link.href = '/login.html';
			show(heading('Sign in to use this room.'), el('p', 'room-lab-lead', 'Your tries at the gate are kept with your account.'));
			next(link);
		} else show(heading('This room could not be opened.'), el('p', 'room-lab-lead', 'Check your connection, then open it again from your map.'));
		return;
	}
	$('room-title').textContent = state.title;
	document.title = `${state.title} · Socratink`;
	// Starting over is a preview tool: a recorded miss stands in the real thing.
	$('reset').hidden = !state.standIn;
	home();
}

void start();
