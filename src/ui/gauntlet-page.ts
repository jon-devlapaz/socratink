import { appConfig } from '../config/app.config.ts';
import { gauntletTopics, isGauntletTopic, type ListenerContent, type PointGrade } from '../learning/gauntlet-content.ts';
import { listenerNames } from '../learning/gauntlet-writer.ts';
import { gauntletStep, isGold, listeners, nextClimb, proceed, startRun, type Move, type Run } from '../learning/gauntlet.ts';
import { gauntletKey, loadCarry } from './gauntlet-carry.ts';
import { mountDictation } from './dictation.ts';
import { requireElement } from './dom.ts';
import wordmark from './brand-wordmark.png';
import { readOrCreateSession } from './session.ts';
import { watchSystemAppearance } from './theme.ts';
import './gauntlet.css';

/** The voice gauntlet page (src/learning/gauntlet.ts). The listener speaks with the browser's own voice;
 * the learner answers with the composer's dictation or by typing. Progress stays in this browser. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => requireElement<T>(`#${id}`);
const params = new URLSearchParams(location.search);
const requested = params.get('topic');
const topic = isGauntletTopic(requested) ? requested : 'opportunity-cost';
/** A map room's gauntlet (`?map=<map conversation>&room=<room id>&title=<room name>`): the model writes each
 * listener when it first asks (gauntlet-writer.ts), and this browser keeps it so later runs ask the same. */
const mapRoom = params.get('map') && params.get('room') ? { map: params.get('map')!, room: params.get('room')!, title: params.get('title') ?? 'This room' } : undefined;
const fixedContent: readonly ListenerContent[] | undefined = mapRoom ? undefined : gauntletTopics[topic].listeners;
const name = (index: number) => listenerNames[index]!;
const lower = (index: number) => name(index).replace(/^An? /, '').toLowerCase();

function speak(text: string): Promise<void> {
	const voice = window.speechSynthesis;
	if (!voice || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve();
	return new Promise((resolve) => {
		const utterance = new SpeechSynthesisUtterance(text);
		utterance.rate = 0.95;
		const done = () => { window.clearTimeout(timer); resolve(); };
		// Some browsers never fire `end` for a voice they cannot load.
		const timer = window.setTimeout(done, 2_000 + text.length * 90);
		utterance.onend = done;
		utterance.onerror = done;
		voice.cancel();
		voice.speak(utterance);
	});
}

function button(label: string, primary: boolean, onClick: () => void) {
	const element = document.createElement('button');
	element.type = 'button';
	element.className = `gauntlet-button${primary ? ' is-primary' : ''}`;
	element.textContent = label;
	element.addEventListener('click', onClick, { once: true });
	return element;
}

async function start() {
	watchSystemAppearance();
	const user = await readOrCreateSession();
	if (!user) {
		location.replace('/login.html');
		return;
	}
	const key = gauntletKey(mapRoom ? `${mapRoom.map}:${mapRoom.room}` : topic, user.userId);
	const questionsKey = mapRoom && `socratink-gauntlet-q-${mapRoom.map}:${mapRoom.room}-${user.userId}`;
	type Written = { version?: number; listeners: Record<number, ListenerContent> };
	let written: Written = { listeners: {} };
	try { if (questionsKey) written = { listeners: {}, ...JSON.parse(localStorage.getItem(questionsKey) ?? '{}') as Partial<Written> }; } catch { /* starts empty */ }
	const contentOf = (index: number) => fixedContent ? fixedContent[index] : written.listeners[index];
	/** The listener's questions: hand-written, kept in this browser, or written now. Undefined when writing failed. */
	async function ensureContent(index: number): Promise<ListenerContent | undefined> {
		const known = contentOf(index);
		if (known || !mapRoom || !questionsKey) return known;
		type Reply = { listener?: ListenerContent; version?: number };
		const reply: Reply = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(mapRoom.map)}/gauntlet/listener`, {
			method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ room: mapRoom.room, listener: index }),
		}).then((response) => response.ok ? response.json() as Promise<Reply> : {}).catch(() => ({}));
		if (!reply.listener) return undefined;
		// A re-drawn map may change the room: questions written for an older version are dropped.
		if (written.version !== reply.version) written = { version: reply.version, listeners: {} };
		written.listeners[index] = reply.listener;
		try { localStorage.setItem(questionsKey, JSON.stringify(written)); } catch { /* private mode: written again next visit */ }
		return reply.listener;
	}
	const conversation = `${user.userId}:gauntlet`;
	const form = $<HTMLFormElement>('answer');
	const input = $<HTMLTextAreaElement>('message');
	const toggle = $<HTMLButtonElement>('dictation-toggle');
	const dictation = mountDictation({ input, toggle, status: $('dictation-status'), onSendRequested: () => form.requestSubmit() });
	let carry = loadCarry(key);
	let run: Run | undefined;
	let busy = false;
	$<HTMLImageElement>('wordmark').src = wordmark;
	$('topic').textContent = mapRoom ? mapRoom.title : gauntletTopics[topic].title;

	/** Shows or hides a part. A part that appears arrives (gauntlet.css `[data-in]`), as a discovery question does. */
	const show = (id: string, on: boolean) => {
		const element = $(id);
		const appearing = on && element.hidden;
		element.hidden = !on;
		if (!appearing) return;
		element.removeAttribute('data-in');
		void element.offsetWidth;
		element.setAttribute('data-in', '');
	};
	let painted = new Set<number>();
	function paintStones(now?: number) {
		const beatenNow = new Set(listeners.map((_, index) => index).filter((index) => typeof carry[index] === 'number'));
		$('stones').toggleAttribute('data-gold', isGold(carry));
		$('stones').setAttribute('aria-label', isGold(carry) ? 'Five listeners, gold' : 'Five listeners');
		$('stones').replaceChildren(...listeners.map((_, index) => {
			const stone = document.createElement('span');
			stone.className = `gauntlet-stone${index === now ? ' is-now' : beatenNow.has(index) ? ' is-beaten' : ''}`;
			// A stone just beaten lands, as a placement mark does on Home.
			if (beatenNow.has(index) && !painted.has(index) && run) stone.dataset.landing = '';
			return stone;
		}));
		painted = beatenNow;
	}
	function introNote() {
		const next = nextClimb(carry);
		const any = listeners.some((_, index) => typeof carry[index] === 'number');
		$('intro-note').textContent = !any ? 'Start with the child.'
			: isGold(carry) ? 'Gold. A run is one returning listener.'
			: next < 0 ? 'All five follow you. One returns on a later day for gold.' : `A listener returns first, then the climb starts at the ${lower(next)}.`;
	}
	function nextRow(...buttons: HTMLButtonElement[]) {
		$('next').replaceChildren(...buttons);
		show('next', true);
		buttons.at(-1)?.focus();
	}
	function save() {
		try { localStorage.setItem(key, JSON.stringify(carry)); } catch { /* private mode: progress lasts this visit */ }
	}

	async function play(move: Move) {
		if (!run) return;
		if (move.kind === 'ask') {
			const who = name(move.listener);
			show('intro', false); show('result', false); show('next', false); show('answer', false); show('ask', false); show('ask', true);
			$('who').textContent = move.retry ? `${who} asks again` : move.returning ? `${who} returns` : `${who} asks`;
			paintStones(move.listener);
			if (!contentOf(move.listener)) $('question').textContent = 'Writing the question…';
			const content = await ensureContent(move.listener);
			if (!content) {
				$('question').textContent = 'The question could not be written. Nothing changed.';
				const asked = move;
				return nextRow(button('Try again', true, () => void play(asked)));
			}
			const question = move.retry ? content.again.text : content.ask.text;
			$('question').textContent = question;
			input.value = '';
			$('orb').classList.replace('is-quiet', 'is-speaking');
			await speak(question);
			$('orb').classList.replace('is-speaking', 'is-quiet');
			show('answer', true);
			dictation.setEnabled(true);
			input.focus();
			return;
		}
		if (move.kind === 'end') return end(move.next);
		const proceedButton = (label: string) => button(label, true, () => { ({ run, move } = proceed(run!)); void play(move); });
		if (move.kind === 'passed') {
			result('The listener follows you.', true);
			return nextRow(proceedButton(move.last ? 'Finish' : 'Next listener'));
		}
		if (move.kind === 'helped') {
			result(move.passed ? 'The listener follows you, after Teach. It returns on a later day, without help.' : 'Not yet. It returns on a later day.', move.passed);
			return nextRow(proceedButton(move.last ? 'Finish' : 'Next listener'));
		}
		if (move.kind === 'teach') {
			const content = contentOf(move.listener)!;
			const taught = move;
			const missed = content.ask.points.filter((_, index) => taught.missed.includes(index));
			const box = $('result');
			const line = document.createElement('p');
			line.className = 'gauntlet-small';
			line.textContent = move.misconception ? `One mix-up to clear: ${content.misconception.toLowerCase()}.`
				: missed.length === content.ask.points.length || missed.length === 0 ? 'Not yet. Here is the idea.'
				: `The missing part: ${missed[0]!.charAt(0).toLowerCase()}${missed[0]!.slice(1)}.`;
			const teach = document.createElement('div');
			teach.className = 'gauntlet-teach';
			const label = document.createElement('p');
			label.className = 'gauntlet-teach-label';
			label.textContent = 'Teach';
			const body = document.createElement('p');
			body.textContent = content.teach;
			teach.append(label, body);
			box.replaceChildren(line, teach);
			show('result', false);
			show('result', true);
			paintStones(move.listener);
			nextRow(proceedButton('Try a new question'));
			void speak(content.teach);
			return;
		}
	}

	function result(text: string, passed: boolean) {
		const box = $('result');
		const verdict = document.createElement('p');
		verdict.className = passed ? 'gauntlet-verdict is-pass' : 'gauntlet-verdict';
		verdict.textContent = text;
		box.replaceChildren(verdict);
		show('result', false);
		show('result', true);
		paintStones();
	}

	function answer(graded: Parameters<typeof gauntletStep>[1]) {
		if (!run) return;
		let move: Move;
		({ run, move } = gauntletStep(run, graded, Date.now()));
		carry = run.carry;
		save();
		void play(move);
	}

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		const text = input.value.trim();
		if (!text || busy || !run) return;
		busy = true;
		dictation.stopForReview();
		dictation.setEnabled(false);
		show('answer', false);
		const box = $('result');
		const checking = document.createElement('p');
		checking.className = 'gauntlet-small gauntlet-checking';
		checking.textContent = 'Checking…';
		box.replaceChildren(checking);
		show('result', true);
		const listener = run.queue[run.at]!;
		const grade: { grade?: PointGrade } = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversation)}/gauntlet`, {
			method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(mapRoom ? { listener, answer: text, question: { ...(run.retry ? contentOf(listener)!.again : contentOf(listener)!.ask),
				misconception: contentOf(listener)!.misconception } } : { topic, listener, again: run.retry, answer: text }),
		}).then((response) => response.ok ? response.json() as Promise<{ grade?: PointGrade }> : {}).catch(() => ({}));
		busy = false;
		if (!grade.grade) {
			checking.classList.remove('gauntlet-checking');
			checking.textContent = 'This answer could not be checked. Nothing changed. Try again.';
			show('answer', true);
			dictation.setEnabled(true);
			return;
		}
		answer(grade.grade);
	});
	input.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			form.requestSubmit();
		}
	});

	function end(next: number) {
		show('ask', false); show('answer', false); show('result', false);
		paintStones();
		const box = $('end');
		// The intro's heading is hidden by now, so the end carries the page's one h1 (axe page-has-heading-one).
		const heading = document.createElement('h1');
		heading.className = 'gauntlet-q';
		heading.textContent = isGold(carry) ? 'Gold. All five follow you, on more than one day.'
			: next < 0 ? 'All five follow you. One returns on a later day for gold.' : `Tomorrow’s climb starts with the ${lower(next)}.`;
		const rows = (run?.verdicts ?? []).map((verdict) => {
			const row = document.createElement('p');
			row.className = 'gauntlet-end-row';
			const stone = document.createElement('span');
			// A pass after Teach is help (PEDAGOGY.md rule 5): it never shows as a beaten stone.
			stone.className = `gauntlet-stone${verdict.passed ? (verdict.afterTeach ? ' is-now' : ' is-beaten') : ''}`;
			const words = document.createElement('span');
			words.textContent = `${name(verdict.listener)}${verdict.afterTeach ? ', after Teach' : verdict.returning ? ', returning' : ''}: ${verdict.passed ? 'followed' : 'not yet'}`;
			row.append(stone, words);
			return row;
		});
		box.replaceChildren(heading, ...rows);
		show('end', true);
		nextRow(button('Back to Socratink', false, () => location.assign('/')));
	}

	paintStones();
	introNote();
	const begin = $<HTMLButtonElement>('begin');
	begin.disabled = false;
	begin.addEventListener('click', () => {
		begin.hidden = true;
		let move: Move;
		({ run, move } = startRun(carry));
		void play(move);
	}, { once: true });
}

void start();
