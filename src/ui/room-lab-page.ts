import { appConfig } from '../config/app.config.ts';
import { curatedHomeId } from '../learning/placement-view.ts';
import { doorOpen, labDay } from '../learning/room-lab-day.ts';
import type { LabView, StoredTurn } from '../learning/room-lab.ts';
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
 * the door again on a later day. The server holds the learner's tries (room-lab-store.ts); the page shows what it sends back. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => requireElement<T>(`#${id}`);
const query = new URLSearchParams(location.search);
const mapId = query.get('map') ?? 'utilitarianism';
const roomId = query.get('room') ?? 'consequences';
/** The learner's calendar day, read each time it is used: a visit can run past midnight. */
const requestedDay = () => labDay(location.search);

/** What the server holds for this learner and room, as it lets the page see it. The page keeps nothing itself. */
type State = LabView & { today: string; standIn?: boolean; counts?: boolean; passedElsewhere?: boolean; alreadyAnswered?: boolean; goalRoom?: boolean };
type Try = State['tries'][number];
type Turn = StoredTurn;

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
	const from = new URLSearchParams(location.hash.slice(1)).get('from');
	$<HTMLAnchorElement>('back-map').href = `/#${new URLSearchParams({ map: from || curatedHomeId(user.userId, mapId), room: roomId })}`;
	offerTutorPick(user.tutorModels);
	$<HTMLImageElement>('wordmark').src = wordmark;
	const path = `${appConfig.chatAgentPath}/${encodeURIComponent(`${user.userId}:room-lab`)}/room-lab`;
	const stage = $('stage');
	// Two places to write: the test paper's ruled answer, and the tutor's composer (the live room's own).
	const paper = { form: $<HTMLFormElement>('answer'), shell: $('answer'), input: $<HTMLTextAreaElement>('door-answer'), send: $<HTMLButtonElement>('hand-in') };
	const desk = { form: $<HTMLFormElement>('chat'), shell: $('desk-composer'), input: $<HTMLTextAreaElement>('message'), send: $<HTMLButtonElement>('send') };
	let mode: 'threshold' | 'paper' | 'desk' = 'threshold';
	const writing = () => mode === 'desk' ? desk : paper;
	const dontKnow = $<HTMLButtonElement>('dont-know');
	const status = $('status');
	let state: State = { title: '', goal: '', topic: '', count: 0, tries: [], today: requestedDay() };
	/** Every reply from the server is the whole room as it now stands. False when the reply is not one. */
	const take = (reply: Partial<State> | undefined): reply is State => { if (!reply || !Array.isArray(reply.tries)) return false; state = reply as State; return true; };
	let busy = false;
	let onSend: (text: string | undefined) => Promise<void> = async () => {};

	const call = async (body: Record<string, unknown>): Promise<(Partial<State> & { error?: { message: string } }) | undefined> => fetch(path, { method: 'POST', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ map: mapId, room: roomId, from: from || undefined, day: requestedDay(), ...tutorField(), ...body }),
	}).then((response) => response.ok || response.status === 400 ? response.json() : undefined).catch(() => undefined);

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
	const stamp = (word: string) => { const mark = el('p', 'room-lab-stamp'); mark.append(el('span', '', word), el('span', 'room-lab-stamp-day', new Date(`${state.tries.at(-1)!.day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))); return mark; };

	function home() {
		compose(false);
		$('door-credit').textContent = state.standIn ? 'Preview only. Passing does not count as a map check or clear the room.'
			: state.passedElsewhere ? 'You passed on another map. This try added no answers here.'
			: !state.counts ? 'This try does not count on a saved map.'
			: state.goalRoom ? 'Door answers count on your map. A final check clears the goal room.'
			: 'Door answers count on your map. To clear this room, you need right answers at least 20 hours apart.';
		const last = state.tries.at(-1);
		if (last?.passed) return passed();
		if (state.door !== undefined) return door();
		if (last && !doorOpen(state.tries, state.today)) return shut(last);
		setState('The door', 'door');
		setMode('threshold');
		const returning = state.tries.length > 0;
		show(el('p', 'gauntlet-who', returning ? 'A NEW DAY' : 'THE DOOR'),
			el('h1', 'gauntlet-q', returning ? `The door to ${state.title} is open for a new try.` : `To enter ${state.title}, show you can ${state.goal.charAt(0).toLowerCase()}${state.goal.slice(1)}.`),
			el('p', 'gauntlet-small', `${state.count} written questions${state.tries.length > 1 ? ' from an earlier try (this room has two sets)' : ''}. Answer from what you know. No hints and no teaching at the door. Show every idea to pass. Miss one, and a tutor works it with you. The door then opens again tomorrow.`));
		next(button('Step up to the door', true, async () => { if (take(await call({ action: 'step' }))) home(); }));
	}

	function door() {
		const at = state.door!;
		const questions = state.questions ?? [];
		setState(`Door · ${at + 1} of ${questions.length}`, 'door');
		next();
		setMode('paper');
		const head = el('div', 'room-lab-paper-head');
		head.append(el('span', '', `Entry test · ${state.title}`), pips('is-ink', questions.length, at + 1, `Question ${at + 1} of ${questions.length}`));
		show(head, el('p', 'room-lab-paper-n', `Question ${at + 1}`), el('p', 'room-lab-card-q room-lab-paper-q', questions[at] ?? ''));
		compose(true, { dontKnow: true });
		onSend = async (text) => {
			status.textContent = 'Recording…';
			// The server marks the answer and keeps it; the last answer of a try comes back with the verdict.
			const reply = await call({ action: 'door', attempt: state.tries.length, question: at, ...(text === undefined ? { dontKnow: true } : { answer: text }) });
			if (!take(reply)) { status.textContent = reply?.error?.message ?? 'This answer could not be recorded. Send it again.'; return; }
			const draft = paper.input.value;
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
		setState('Door passed', 'open');
		setMode('threshold');
		show(stamp('Through'), el('h1', 'gauntlet-q', `You are through the door to ${state.title}.`),
			el('p', 'gauntlet-small', 'You showed every key idea. Passing the door alone does not clear the room.'));
		next();
	}

	function shut(last: Try) {
		setState('Door opens tomorrow', 'shut');
		// One row for each missed question: its first sentence, and how many ideas the door did not see in the answer.
		// The ideas themselves stay with the tutor.
		const missed = [...new Set(last.gaps.map((gap) => gap.prompt))];
		const list = el('ul', 'room-lab-missed');
		list.append(...missed.map((prompt) => {
			const ideas = last.gaps.filter((gap) => gap.prompt === prompt).length;
			const row = el('li', '');
			row.append(el('span', '', prompt.match(/^.*?[.?!](?=\s)/)?.[0] ?? prompt), el('span', 'room-lab-missed-n', `${ideas} ${ideas === 1 ? 'idea' : 'ideas'} not seen`));
			return row;
		}));
		const teach = state.teach ?? { turns: [], worked: [] };
		const done = teach.worked.length >= last.gaps.length;
		setMode('threshold');
		show(stamp('Not through'), el('h1', 'gauntlet-q', 'Not through today.'),
			el('p', 'gauntlet-small', missed.length === 1 ? 'The door did not see every idea in this answer:' : 'The door did not see every idea in these answers:'), list,
			el('p', 'gauntlet-small', `${done ? 'You have worked every gap with the tutor today.' : 'A tutor will work these with you now.'} The door opens again tomorrow with the other set of questions. Other rooms stay open.`));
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
		let sending: string | undefined;
		const held = () => state.teach ?? { turns: [], worked: [] };
		const turns = () => sending !== undefined && held().turns.at(-1)?.who !== 'learner' ? [...held().turns, { who: 'learner' as const, text: sending }] : held().turns;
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
				el('span', '', left === 0 ? `${last.gaps.length === 1 ? 'The gap is' : `All ${last.gaps.length} gaps are`} worked today. This does not open the door: tomorrow's test does.`
					: `${last.gaps.length} ${last.gaps.length === 1 ? 'gap' : 'gaps'} from the door · ${worked.length} worked. Nothing here is graded.`));
			// The last tutor turn is the active one, as in the live room: its question sits on the card (#active-turn).
			const lastTutor = all.at(-1)?.who === 'tutor' ? all.length - 1 : -1;
			const active = el('div', '');
			active.id = 'active-turn';
			if (lastTutor >= 0) active.append(turnNode(all[lastTutor]!, true, lastTutor >= painted));
			log.replaceChildren(...all.filter((_, at) => at !== lastTutor).map((turn) => turnNode(turn, false, false)), ...(lastTutor >= 0 ? [active] : []));
			if (worked.length > shownWorked) { gaps.removeAttribute('data-bump'); void gaps.offsetWidth; gaps.dataset.bump = ''; }
			// A tutor reply is read from its first line, so it scrolls to its start; the learner's own words to their end.
			log.lastElementChild?.scrollIntoView({ block: lastTutor >= painted ? 'start' : 'end' });
			painted = all.length;
			shownWorked = worked.length;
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
			const reply = await call({ action: 'teach', ...(sending === undefined ? {} : { text: sending }) });
			lock(false);
			if (!take(reply)) {
				waiting.className = 'turn error';
				waiting.replaceChildren(el('p', '', 'The tutor could not reply.'));
				return next(button('Try again', true, () => { next(); void ask(); }));
			}
			sending = undefined;
			paint();
			compose(true, { placeholder: 'Your reply' });
			if (held().worked.length >= last.gaps.length) next(button('Done for today', false, home));
		};
		onSend = async (text) => {
			if (text === undefined) return;
			sending = text;
			paint();
			desk.input.value = '';
			await ask();
		};
		if (held().turns.at(-1)?.who === 'tutor') compose(true, { placeholder: 'Your reply' });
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
	$('reset').addEventListener('click', async () => { if (take(await call({ action: 'reset' }))) home(); });

	$('reset').hidden = true;
	if (!take(await call({ action: 'open' }))) {
		// On the live site the room is for signed-in learners, so their tries are kept with their account.
		if (user.kind === 'guest') {
			const link = el('a', 'gauntlet-button is-primary', 'Sign in');
			link.href = '/login.html';
			show(el('h1', 'gauntlet-q', 'Sign in to use this room.'), el('p', 'gauntlet-small', 'Your tries at the door are kept with your account.'), link);
		} else show(el('p', 'gauntlet-small', 'This room could not be opened.'));
		return;
	}
	$('room-title').textContent = state.title;
	document.title = `${state.title} · Socratink`;
	// Starting over is a preview tool: a recorded miss stands in the real thing.
	$('reset').hidden = !state.standIn;
	home();
}

void start();
