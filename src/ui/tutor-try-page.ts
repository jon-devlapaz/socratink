import { appConfig } from '../config/app.config.ts';
import { hintRequestText } from './chat-turns.ts';
import wordmark from './brand-wordmark.png';
import { requireElement } from './dom.ts';
import { readOrCreateSession } from './session.ts';
import { watchSystemAppearance } from './theme.ts';
import './room-lab.css';
import './tutor-try.css';

/** Jon's blind try of the short tutor (src/server/tutor-try.ts). The server holds everything, so a reload goes on from the same place. */
type View = { step: 1 | 2 | 3; roomsDone: number; number: number; topics: { id: string; topic: string; rooms: { id: string; title: string }[] }[];
	room?: { title: string; topic: string; done: boolean; q: number; count: number; question?: string; reading?: { title: string; author: string; section: string; minutes: number; url: string }; turns: { learner: string; tutor: string; question: string; seeIt?: boolean }[]; waiting?: { said: string; replies: string[] } };
	pair?: string[]; result?: { guess: { first: string; keep: string; why: string }; names: Record<'today' | 'short', string>; today: number; short: number; same: number; pair: { title: string; tutor: string }[] };
	failed?: true; error?: { message: string } };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => requireElement<T>(`#${id}`);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
	const node = document.createElement(tag);
	node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
};
const group = (title: string, ...nodes: HTMLElement[]) => { const box = el('section', 'try-group'); box.append(el('h2', '', title), ...nodes); return box; };

async function start() {
	watchSystemAppearance();
	$<HTMLImageElement>('wordmark').src = wordmark;
	const user = await readOrCreateSession();
	if (!user) return location.replace('/login.html');
	const path = `${appConfig.chatAgentPath}/${encodeURIComponent(`${user.userId}:tutor-try`)}/tutor-try`;
	const [stage, log, keys, status, write, words] = [$('stage'), $('log'), $('keys'), $('status'), $<HTMLFormElement>('write'), $<HTMLTextAreaElement>('words')];
	let view: View;
	let busy = false;

	const send = async (body: Record<string, unknown>, waiting = '') => {
		if (busy) return;
		busy = true;
		status.textContent = waiting;
		for (const control of document.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>('button, textarea')) control.disabled = true;
		// guard-ok: hidden-failure (no reply is said below, and their words stay in the box)
		const reply = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
			.then((response) => response.ok || response.status === 400 ? response.json() as Promise<View> : undefined).catch(() => undefined);
		busy = false;
		if (reply && !reply.failed && !reply.error) {
			view = reply;
			if (body.action === 'say') words.value = '';
			draw();
			return;
		}
		// Their words stay in the box, and the same key sends them again.
		for (const control of document.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>('button, textarea')) control.disabled = false;
		status.textContent = reply?.error?.message ?? 'No reply came. Your words are still here, so send them again.';
	};
	const key = (label: string, act: () => void, look = '') => { const button = el('button', `gauntlet-button ${look}`.trim(), label); button.type = 'button'; button.addEventListener('click', act); return button; };
	const say = (text: string) => void send({ action: 'say', text, turn: view.room!.turns.length }, view.step === 1 ? 'Both tutors are writing. This can take 15 seconds.' : 'The tutor is writing.');

	const rooms = () => {
		const list = el('div', 'try-group');
		for (const { topic, id, rooms: left } of view.topics) {
			const row = el('div', 'try-list');
			row.append(...left.map((room) => key(room.title, () => void send({ action: 'choose', topic: id, room: room.id }))));
			if (left.length) list.append(group(topic, row));
		}
		return list;
	};
	const stepTwo = () => {
		const row = el('div', 'try-list');
		row.append(...view.topics.filter(({ rooms: left }) => left.length >= 2).map(({ id, topic }) => key(topic, () => void send({ action: 'step-two', topic: id }))));
		return row;
	};

	const drawRoom = (room: NonNullable<View['room']>) => {
		$('where').textContent = view.step === 1 ? `Step 1, room ${view.number}` : `Step 2, room ${view.number} of 2`;
		log.replaceChildren(...room.turns.map((turn, at) => {
			const box = el('div', 'try-turn');
			if (turn.question !== room.turns[at - 1]?.question) box.append(el('p', 'try-asked', turn.question));
			box.append(el('p', 'try-said', turn.learner), el('p', '', turn.tutor));
			return box;
		}));
		if (room.waiting) {
			if (room.question && room.question !== room.turns.at(-1)?.question) log.append(el('p', 'try-asked', room.question));
			const box = el('div', 'try-turn');
			box.append(el('p', 'try-said', room.waiting.said));
			log.append(box);
			const pair = el('div', 'try-pair');
			pair.append(...room.waiting.replies.map((reply, which) => {
				const choice = el('article', 'try-choice');
				choice.append(el('p', 'try-reply', reply || '(This tutor said nothing.)'), key('Go on with this one', () => void send({ action: 'pick', which })));
				return choice;
			}));
			stage.append(el('h1', 'room-lab-q', 'Which reply helps you more?'), pair);
			keys.append(key('No difference', () => void send({ action: 'pick', which: 'same' })));
			return;
		}
		if (room.done) {
			stage.append(el('h1', 'room-lab-q', `That was the last question in ${room.title}.`));
			if (view.step === 2) {
				keys.append(view.number === 1 ? key('Next room', () => void send({ action: 'next-room' }), 'is-primary') : key('Say what you thought', () => void send({ action: 'to-end' }), 'is-primary'));
				return;
			}
			if (view.roomsDone < 4) stage.append(el('p', 'room-lab-lead', view.roomsDone < 2 ? 'Pick your next room.' : 'Pick another room, or go on to step 2.'), rooms());
			if (view.roomsDone >= 2) stage.append(el('h2', 'room-lab-q', 'Step 2: two whole rooms'), el('p', 'room-lab-lead', 'One tutor teaches each room. Pick a topic, and chance picks the two rooms and who teaches which.'), stepTwo());
			return;
		}
		stage.append(el('p', 'room-lab-lead', `${room.topic}, ${room.title}. Question ${room.q + 1} of ${room.count}.`), el('h1', 'room-lab-q', room.question));
		if (room.reading) {
			const { title, author, section, minutes, url } = room.reading;
			const link = el('a', '', `${title}, ${section}`);
			Object.assign(link, { href: url, target: '_blank', rel: 'noopener' });
			const line = el('p', 'room-lab-lead', `Reading, if you want it (${author}, ${minutes} min): `);
			line.append(link);
			stage.insertBefore(line, stage.lastElementChild);
		}
		write.hidden = false;
		const kept = room.turns.at(-1)?.seeIt;
		if (kept) keys.append(key('See it', () => void send({ action: 'see-it' })));
		keys.append(key('I don’t know yet', () => say("I don't know yet")), key('Hint', () => say(hintRequestText)), key('Send', () => write.requestSubmit(), 'is-primary'));
	};

	const drawEnd = (pair: string[]) => {
		$('where').textContent = 'Last step';
		const pick = (name: string, title: string, options: string[]) => {
			const box = el('fieldset', 'try-group');
			box.append(el('legend', '', title), ...options.map((label, value) => {
				const row = el('label', '', undefined);
				const input = el('input', '');
				Object.assign(input, { type: 'radio', name, value: String((value + 1) % 3) });
				row.append(input, label);
				return row;
			}));
			return box;
		};
		stage.append(el('h1', 'room-lab-q', 'Before the names open'), pick('first', 'Which room was today’s tutor?', [...pair, 'I can’t tell']), pick('keep', 'Which tutor would you rather keep?', [`The one in ${pair[0]}`, `The one in ${pair[1]}`, 'No difference']));
		write.hidden = false;
		$('words-label').textContent = 'Why?';
		words.placeholder = 'What made the difference';
		const picked = (name: string) => { const input = document.querySelector<HTMLInputElement>(`input[name=${name}]:checked`); return input ? Number(input.value) : undefined; };
		keys.append(key('Open the names', () => void send({ action: 'guess', first: picked('first'), keep: picked('keep'), why: words.value }), 'is-primary'));
	};

	const drawResult = (result: NonNullable<View['result']>) => {
		$('where').textContent = 'Done';
		const line = (text: string) => el('p', 'room-lab-lead', text);
		const kept = result.pair[Number(result.guess.keep) - 1];
		stage.append(el('h1', 'room-lab-q', kept ? `You’d keep: ${kept.tutor}` : 'You saw no difference in step 2.'),
			group('Step 2', ...result.pair.map(({ title, tutor }) => line(`${title}: ${tutor}`)), line(result.guess.first === '0' ? 'You couldn’t tell which was today’s.' : `You guessed that today’s was in ${result.pair[Number(result.guess.first) - 1]!.title}.`)),
			group('Step 1, your picks', line(`${result.names.today}: ${result.today}`), line(`${result.names.short}: ${result.short}`), line(`No difference: ${result.same}`)),
			line('Your answers are saved. Tell Claude you’re done.'));
	};

	const draw = () => {
		stage.replaceChildren();
		log.replaceChildren();
		keys.replaceChildren();
		status.textContent = '';
		write.hidden = true;
		words.disabled = false;
		if (view.result) drawResult(view.result);
		else if (view.step === 3) drawEnd(view.pair!);
		else if (view.room) drawRoom(view.room);
		else {
			$('where').textContent = 'Two tutors';
			stage.append(el('h1', 'room-lab-q', 'Two tutors, no names'),
				el('p', 'room-lab-lead', 'After each answer you get two replies. Go on with the one that helps you more. The order changes every time. Do about four rooms, then two whole rooms with one tutor each. You can close the page and come back.'),
				el('p', 'room-lab-lead', 'Pick a room you know little about.'), rooms());
		}
		const now = stage.querySelector<HTMLElement>('h1');
		if (now) { now.tabIndex = -1; now.focus({ preventScroll: true }); }
		(view.room?.turns.length && !view.room.waiting ? log.lastElementChild : view.room?.waiting ? log.lastElementChild : document.body)?.scrollIntoView({ block: 'start' });
	};
	write.addEventListener('submit', (event) => { event.preventDefault(); if (view.step !== 3 && words.value.trim()) say(words.value); });
	words.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); write.requestSubmit(); } });
	await send({ action: 'open' }, 'Opening');
}
void start();
