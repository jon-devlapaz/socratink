import { appConfig } from '../config/app.config.ts';
import { gauntletTopics, isGauntletTopic, type PointGrade } from '../learning/gauntlet-content.ts';
import { gauntletStep, isGold, listeners, nextClimb, proceed, startRun, type Carry, type Move, type Run } from '../learning/gauntlet.ts';
import { readBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';
import { mountDictation } from './dictation.ts';
import { requireElement } from './dom.ts';
import wordmark from './brand-wordmark.png';
import { readOrCreateSession } from './session.ts';
import { offerTutorPick, tutorField } from './tutor-pick.ts';
import { watchSystemAppearance } from './theme.ts';
import './gauntlet.css';

/** The voice gauntlet page (src/learning/gauntlet.ts). The listener speaks with the browser's own voice;
 * the learner answers with the composer's dictation or by typing. Progress stays in this browser. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => requireElement<T>(`#${id}`);
const requested = new URLSearchParams(location.search).get('topic');
const topic = isGauntletTopic(requested) ? requested : 'opportunity-cost';
const gauntletContent = gauntletTopics[topic].listeners;
const name = (index: number) => gauntletContent[index]!.who;
const lower = (index: number) => name(index).replace(/^An? /, '').toLowerCase();

function loadCarry(key: string): Carry {
	try {
		const value = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
		if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
		return Object.fromEntries(Object.entries(value).filter(([index, at]) => gauntletContent[Number(index)] && typeof at === 'number')) as Carry;
	} catch {
		return {};
	}
}

/** Voice is on unless the learner turned it off in this browser. */
let voiceOn = readBrowserStorage(appConfig.gauntletVoiceStorageKey).value !== 'off';

function mountVoiceSwitch() {
	const toggle = $<HTMLButtonElement>('voice');
	const paint = () => {
		toggle.setAttribute('aria-checked', String(voiceOn));
		toggle.textContent = voiceOn ? 'Voice on' : 'Voice off';
	};
	paint();
	toggle.addEventListener('click', () => {
		voiceOn = !voiceOn;
		writeBrowserStorage(appConfig.gauntletVoiceStorageKey, voiceOn ? 'on' : 'off');
		paint();
		// Ends the question being read, so its answer opens now.
		if (!voiceOn) window.speechSynthesis?.cancel();
	});
}

function speak(text: string): Promise<void> {
	const voice = window.speechSynthesis;
	if (!voiceOn || !voice || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve();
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
	mountVoiceSwitch();
	const user = await readOrCreateSession();
	if (!user) {
		location.replace('/login.html');
		return;
	}
	offerTutorPick(user.tutorModels);
	const key = `socratink-gauntlet-${topic}-${user.userId}`;
	const conversation = `${user.userId}:gauntlet`;
	const form = $<HTMLFormElement>('answer');
	const input = $<HTMLTextAreaElement>('message');
	const send = $<HTMLButtonElement>('send');
	const lockAnswer = (locked: boolean) => { input.readOnly = locked; send.disabled = locked; };
	const toggle = $<HTMLButtonElement>('dictation-toggle');
	const dictation = mountDictation({ input, toggle, status: $('dictation-status'), onSendRequested: () => form.requestSubmit() });
	let carry = loadCarry(key);
	let run: Run | undefined;
	let busy = false;
	$<HTMLImageElement>('wordmark').src = wordmark;
	$('topic').textContent = gauntletTopics[topic].title;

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
			const content = gauntletContent[move.listener]!;
			const question = move.retry ? content.again.text : content.ask.text;
			show('intro', false); show('result', false); show('next', false); show('answer', false); show('ask', false); show('ask', true);
			$('who').textContent = move.retry ? `${content.who} asks again` : move.returning ? `${content.who} returns` : `${content.who} asks`;
			$('question').textContent = question;
			input.value = '';
			paintStones(move.listener);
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
			const content = gauntletContent[move.listener]!;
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
		// The answer stays in view, as sent, while it is checked; the field lets go of focus as it did when it hid.
		lockAnswer(true);
		input.blur();
		const box = $('result');
		const checking = document.createElement('p');
		checking.className = 'gauntlet-small gauntlet-checking';
		checking.textContent = 'Checking…';
		box.replaceChildren(checking);
		show('result', true);
		const listener = run.queue[run.at]!;
		const grade: { grade?: PointGrade } = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversation)}/gauntlet`, {
			method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ topic, listener, again: run.retry, answer: text, ...tutorField() }),
		}).then((response) => response.ok ? response.json() as Promise<{ grade?: PointGrade }> : {}).catch(() => ({}));
		busy = false;
		lockAnswer(false);
		if (!grade.grade) {
			checking.classList.remove('gauntlet-checking');
			checking.textContent = 'This answer could not be checked. Nothing changed. Try again.';
			dictation.setEnabled(true);
			return;
		}
		show('answer', false);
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
