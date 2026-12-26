import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { pageGoals } from './client/page-goals.ts';
import { checkTrayOwner } from './client/tray-owner.ts';
import { describeFile, isPartial, nameOf, onHome, partOf, titled, tray, type TrayThing } from './client/tray.ts';

/** The tray at the foot of Home (DESIGN-SYSTEM.md, "The tray"): where a learner's own page, file or words come in. It
 * goes to the tutor with their first message (chat-surface.tsx). The + in the writing field opens it, and on Begin so does
 * its lip at the foot of the page. What lies in it makes that field a folder, with its name on the tab. */

const openEvent = 'socratink:open-tray';
/** Another sheet (the menu, Settings) is over Home: a file let go there does nothing. */
const underSheet = () => Boolean(document.querySelector('[role="dialog"][data-state="open"]'));

export const sheetIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 3.5h7.8l3.7 3.7v13.3H6.5zM14 3.5v4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const nextIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const plusIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
const openTray = () => window.dispatchEvent(new Event(openEvent));

/** The tray as it may be shown: covered, it says nothing about what is in it. */
function useTray() {
	const { thing, covered, ...rest } = useSyncExternalStore(tray.subscribe, tray.read);
	return { ...rest, covered, thing: covered ? undefined : thing, hidden: Boolean(covered && thing) };
}

/** The way into the tray from inside the writing field (tray.css shows it on Home only). */
export function TrayKey() {
	const { thing, ready, reading, hidden } = useTray();
	if (thing || reading || hidden) return null;
	return (
		<Button size="icon" variant="ghost" className="tray-open" type="button" disabled={!ready} aria-haspopup="dialog" aria-label="Add pages"
			onClick={openTray}>
			{plusIcon}
		</Button>
	);
}

/** Which of the page's goals is showing, and the way to the next, in the place of the + (hand.css). Tab does it from the field. */
export function GoalNext() {
	const goals = useSyncExternalStore(pageGoals.subscribe, pageGoals.read);
	const count = goals?.goals.length ?? 0;
	if (!goals || count < 2) return null;
	const place = `${goals.at + 1} of ${count}`;
	return (
		<button type="button" className="goal-next" data-last={goals.at + 1 === count ? '' : undefined} aria-label={`${place}, another goal`}
			// The field keeps the caret, and a phone its keyboard.
			onMouseDown={(event) => event.preventDefault()} onClick={() => pageGoals.turn(1)}>
			<span>{place}</span>{nextIcon}<kbd aria-hidden="true">Tab</kbd>
		</button>
	);
}

/** What will go with the message: a folder's back standing up behind the writing field, which is its front, with the page's
 * name on the tab. Pressing it opens the tray, where it can be taken out. It slides away with the name it had. */
export function TrayChip() {
	const { thing, reading, covered, hidden } = useTray();
	const up = Boolean(thing || reading || hidden);
	const last = useRef('');
	if (up) last.current = reading ? titled(reading) : thing ? titled(nameOf(thing)) : covered === 'failed' ? 'Couldn’t check who’s here' : 'One moment';
	return (
		<div className="tray-chip" data-up={up ? '' : undefined}>
			<div className="tray-folder">
				<button type="button" className="tray-tab" aria-haspopup="dialog" aria-label={reading ? `Reading ${reading}` : thing ? `Open ${nameOf(thing)}` : undefined} data-reading={reading ? '' : undefined} onClick={openTray}>
					<span>{last.current}</span>
				</button>
			</div>
		</div>
	);
}

/** Under the writing field's page, the edges of the other goals the document offers (page-goals.ts). They go round, so none is lost.
 * A press on them is GoalNext's, which has the name and the keyboard. */
export function TrayMore() {
	const goals = useSyncExternalStore(pageGoals.subscribe, pageGoals.read);
	const goal = goals?.goals[goals.at];
	return (
		<>
			<p role="status" className="sr-only tray-goal">
				{!goals ? '' : goal ? `Goal ${goals.at + 1} of ${goals.goals.length}: ${goal}` : goals.state === 'reading' ? 'Reading it for goals' : goals.state === 'failed' ? 'It couldn’t be read for goals. Say it your own way.' : 'No goals to suggest. Say it your own way.'}
			</p>
			{goals && goals.goals.length > 1 && (
				<button type="button" className="tray-more" tabIndex={-1} aria-hidden="true" onMouseDown={(event) => event.preventDefault()} onClick={() => pageGoals.turn(1)}>
					{goals.goals.length > 2 && <span />}<span />
				</button>
			)}
		</>
	);
}

/** The tray gives focus back to the key that opened it. After a tap that key draws no ring (Safari would draw one). */
function quietFocus() {
	const key = document.activeElement;
	if (!(key instanceof HTMLElement) || key === document.body) return;
	key.dataset.tapped = '';
	key.addEventListener('blur', () => { delete key.dataset.tapped; }, { once: true });
}

export function Tray() {
	const { thing, draft, ready, covered, unkept, reading, hidden } = useTray();
	const dialog = useRef<HTMLDialogElement>(null);
	const tapped = useRef(false);
	/** The lip opened it, so focus goes back there. */
	const byLip = useRef(false);
	const title = useRef<HTMLHeadingElement>(null);
	/** Words just taken out stand in the paste field: Done must not lay them back in. */
	const takenOut = useRef(false);
	const picker = useRef<HTMLInputElement>(null);
	const [writing, setWriting] = useState(false);
	const [error, setError] = useState('');
	/** A file is held over the page: the well says it can be let go. */
	const [over, setOver] = useState(false);
	/** A file has just been read and the sheet is on its way out: it leaves at the height it had. */
	const [leaving, setLeaving] = useState(false);

	/** The title takes focus, not Done: Safari draws a ring on a key it focuses itself, even after a tap. */
	const open = (from?: unknown) => {
		if (dialog.current?.open || !tray.read().ready) return;
		byLip.current = from === 'lip';
		setLeaving(false);
		dialog.current?.showModal();
		title.current?.focus({ preventScroll: true });
	};
	const close = () => dialog.current?.close();

	async function put(file: File, from?: number) {
		const now = tray.read();
		if (!now.ready) return;
		if (now.reading || (now.thing && !from)) { setError('Take this out first. You can add one thing at a time.'); return; }
		setError('');
		setWriting(false);
		const wrong = await tray.putFile(file, from);
		if (wrong) setError(wrong);
		else if (!from) landed();
	}

	/** The page is in: the tray shuts and the writing field has it. One the tutor can't read whole stays open to say so. */
	function landed() {
		const { thing, covered } = tray.read();
		if (!thing || covered || isPartial(thing) || !dialog.current?.open) return;
		tapped.current = false;
		setLeaving(thing.kind === 'file');
		close();
		document.getElementById('message')?.focus();
	}

	useEffect(() => {
		let openedByDrag = false;
		const holdsFile = (event: DragEvent) => onHome() && event.dataTransfer?.types.includes('Files');
		const dragOver = (event: DragEvent) => {
			if (!holdsFile(event)) return;
			event.preventDefault();
			if (underSheet()) return;
			if (!dialog.current?.open) { openedByDrag = true; open(); }
			setOver(true);
		};
		const dragLeave = (event: DragEvent) => {
			// Only leaving the window has nothing to enter; between two parts of the page the drag goes on.
			if (event.relatedTarget) return;
			setOver(false);
			if (openedByDrag) close();
			openedByDrag = false;
		};
		const drop = (event: DragEvent) => {
			if (!holdsFile(event)) return;
			event.preventDefault();
			if (underSheet()) return;
			openedByDrag = false;
			setOver(false);
			const item = event.dataTransfer?.items[0];
			const file = event.dataTransfer?.files[0];
			if (item?.webkitGetAsEntry()?.isDirectory) setError('That’s a folder. Pick one file from it.');
			else if (file) void put(file);
		};
		window.addEventListener(openEvent, open);
		window.addEventListener('dragover', dragOver);
		window.addEventListener('dragleave', dragLeave);
		window.addEventListener('drop', drop);
		return () => {
			window.removeEventListener(openEvent, open);
			window.removeEventListener('dragover', dragOver);
			window.removeEventListener('dragleave', dragLeave);
			window.removeEventListener('drop', drop);
		};
	}, []);

	useEffect(() => {
		if (!unkept) return;
		const ask = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener('beforeunload', ask);
		return () => window.removeEventListener('beforeunload', ask);
	}, [unkept]);

	const write = () => { setError(''); setWriting(true); takenOut.current = false; };
	const addWords = () => { tray.putWords(); setWriting(false); landed(); };
	const takeOut = () => {
		setError('');
		tray.takeOut();
		if (thing?.kind === 'words') { write(); takenOut.current = true; }
		else { setWriting(false); requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>('.tray-lines button')?.focus()); }
	};

	const holds = thing || reading || hidden ? 'Your pages' : undefined;
	const pasting = writing && !thing;
	/** Nothing to look at yet: the sheet is the lip and two lines, no taller. */
	const short = !covered && !pasting && !over && (!thing || leaving);
	const view = `${short} ${pasting} ${Boolean(thing)}`;
	useGrow(dialog, view);
	// The key that was pressed may have gone with what it changed.
	useEffect(() => { if (dialog.current?.open && document.activeElement === document.body) title.current?.focus({ preventScroll: true }); }, [view]);
	return (
		<>
			<TrayLip holds={holds} ready={ready} dialog={dialog} onOpen={() => open('lip')} />
			<div className="tray-shade" aria-hidden="true" />
			<dialog ref={dialog} className="tray" aria-labelledby="tray-title" aria-describedby="tray-note" data-over={over ? '' : undefined} data-short={short ? '' : undefined}
				onTransitionEnd={(event) => { if (event.target === event.currentTarget && !event.currentTarget.open) setLeaving(false); }}
				onPointerDownCapture={() => { tapped.current = true; }} onKeyDownCapture={() => { tapped.current = false; }}
				onClose={() => {
					setError('');
					// The key that opened the tray may be gone by now: a page in it takes the + away, and one taken out takes its folder.
					const at = document.activeElement;
					if (at === document.body || dialog.current?.contains(at) || at?.matches('.tray-chip:not([data-up]) .tray-tab')) document.querySelector<HTMLElement>(byLip.current ? '.tray-lip button' : '.tray-open, .tray-chip[data-up] .tray-tab')?.focus();
					if (tapped.current) quietFocus();
				}}
				onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
				<div className="tray-body">
					<div className="tray-head" {...usePullDown(dialog, close, short)}>
						{(!holds || short) && <span className="tray-head-lip" aria-hidden="true">Add pages</span>}
						<h2 id="tray-title" ref={title} tabIndex={-1}>Your pages</h2>
						<button type="button" className="tray-key" onClick={() => { if (pasting && !covered && draft.trim() && !takenOut.current) addWords(); else close(); }}>Done</button>
					</div>
					{covered ? (
						<>
							<div className="tray-well">
								<p role="status">{covered === 'failed' ? 'Socratink couldn’t check who’s here. Your pages are safe.' : 'One moment.'}</p>
							</div>
							{covered === 'failed' && <div className="tray-actions"><button type="button" className="tray-key" onClick={() => void checkTrayOwner()}>Try again</button></div>}
						</>
					) : short ? (
						<div className="tray-lines">
							{reading || thing ? (
								<>
									<p role="status">{reading ? `Reading ${reading}` : titled(nameOf(thing!))}</p>
									<button type="button" onClick={takeOut}>Take it out</button>
								</>
							) : (
								<>
									<button type="button" onClick={() => picker.current?.click()}>Choose a file</button>
									<button type="button" onClick={write}>Paste words</button>
								</>
							)}
						</div>
					) : pasting ? (
						<>
							<textarea autoFocus className="tray-words" aria-label="The words you’re studying" placeholder="Paste a page or a section here"
								value={draft} onChange={(event) => { takenOut.current = false; tray.write(event.target.value); }} />
							<div className="tray-actions">
								<button type="button" className="discovery-primary" disabled={!draft.trim()}
									onClick={addWords}>
									Add text
								</button>
								<button type="button" className="discovery-quiet" onClick={() => setWriting(false)}>Back</button>
							</div>
						</>
					) : (
						<>
							<div className="tray-well">
								{thing ? <Sheet thing={thing} /> : <p>Let go to lay it here.</p>}
							</div>
							{thing && isPartial(thing) && <Part thing={thing} onStart={(from) => { if (thing.kind === 'file') void put(thing.file, from); }} />}
							{thing && <div className="tray-actions"><button type="button" className="tray-key" onClick={takeOut}>Take it out</button></div>}
						</>
					)}
					<p className="tray-error" role="alert">{error}</p>
					<p className="tray-note" id="tray-note">
						When you add a page, its words go to Socratink’s AI tutor to suggest goals. They join your chat only when you send.
						{thing?.kind === 'file' && ' Opening a library topic takes the file out.'}
						{unkept && ' This browser couldn’t keep these words. Opening a library topic takes them out.'}
					</p>
				</div>
				<input ref={picker} type="file" hidden accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" aria-label="A file you’re studying"
					onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void put(file); }} />
				<p className="sr-only" role="status">{thing ? `In your pages: ${nameOf(thing)}` : ''}</p>
			</dialog>
		</>
	);
}

/** What the tutor gets of a thing it can't read whole. A long PDF can start at another page, as a chapter inside a book does. */
function Part({ thing, onStart }: { thing: TrayThing; onStart: (from: number) => void }) {
	const { pages, cut } = partOf(thing);
	if (!pages) return <p className="tray-part" role="status">This is longer than the tutor can read at once. It gets the first part, about 25 pages.{thing.kind === 'words' && ' The rest stays here, under Paste words.'}</p>;
	const read = pages.to - pages.from + 1;
	const scans = pages.blank > 0 && <p role="status">{pages.blank} of these {read} pages {pages.blank === 1 ? 'has' : 'have'} little or no text the tutor can read. {pages.blank === 1 ? 'It may be a scan or a picture' : 'They may be scans or pictures'}.</p>;
	if (!cut) return <div className="tray-part">{scans}</div>;
	return (
		<form className="tray-part" onSubmit={(event) => {
			event.preventDefault();
			onStart(Number(new FormData(event.currentTarget).get('from')));
		}}>
			<p role="status">The tutor gets {pages.from === pages.to ? `page ${pages.from}` : `pages ${pages.from} to ${pages.to}`} of {pages.total}.</p>
			{scans}
			<label htmlFor="tray-from">Start at page</label>
			<input key={pages.from} id="tray-from" name="from" type="number" inputMode="numeric" required min={1} max={pages.total} defaultValue={pages.from} />
			<button type="submit" className="tray-key">Set</button>
		</form>
	);
}

/** The thing itself, as a sheet of paper lying in the tray. */
function Sheet({ thing }: { thing: TrayThing }) {
	return (
		<div className="tray-sheet">
			{thing.kind === 'file' && <><strong>{thing.file.name}</strong><span>{describeFile(thing.file)}</span></>}
			<p className="tray-sheet-words">{thing.text.replace(/[^\P{C}\p{Cf}\n\t]/gu, '').replace(/^\s*\n/, '').slice(0, 600)}</p>
		</div>
	);
}

/** The tray's lip at the foot of Begin: a little bevel with two words on it. With something in it the words go: the folder says it. */
function TrayLip({ holds, ready, dialog, onOpen }: { holds?: string; ready?: boolean; dialog: { current: HTMLDialogElement | null }; onOpen: () => void }) {
	return (
		<div className="tray-lip" data-full={holds === undefined ? undefined : ''}>
			<button type="button" disabled={!ready} aria-haspopup="dialog" aria-label={holds} {...usePullUp(dialog, onOpen)}>
				<span>Add pages</span>
			</button>
		</div>
	);
}

/** What lies in the open sheet has changed, and its height with it: its top edge slides to the new height, not jumps. */
function useGrow(dialog: { current: HTMLDialogElement | null }, view: string) {
	const height = useRef(0);
	useLayoutEffect(() => {
		const sheet = dialog.current;
		if (!sheet) return;
		const by = sheet.offsetHeight - height.current;
		if (sheet.open && height.current && by && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
			// Added to the sheet's own place, so a press that shuts it meanwhile still slides it from where it is.
			sheet.animate({ transform: [`translateY(${by}px)`, 'translateY(0)'] }, { id: 'grow', duration: 240, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', composite: 'add' });
		}
	}, [dialog, view]);
	useLayoutEffect(() => { height.current = dialog.current?.offsetHeight ?? 0; });
}

/** How far below fully open the tray stands right now, part-way through a slide too, so a finger can catch it there. */
function catchIt(sheet: HTMLElement) {
	const below = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
	for (const each of sheet.getAnimations()) if (each.id === 'grow') each.cancel();
	return below;
}

/** Puts the tray where the finger has it, with a little give past fully open, and dims the desk by as much as it is up. The
 * lip's words give way to the tray's own over the first of the pull. */
function carry(sheet: HTMLElement, down: number) {
	sheet.dataset.dragging = '';
	sheet.style.transform = `translateY(${down < 0 ? down * 0.12 : down}px)`;
	shadeOf(sheet)?.style.setProperty('opacity', String(1 - Math.min(Math.max(down / sheet.offsetHeight, 0), 1)));
	sheet.style.setProperty('--risen', String(Math.min(Math.max((sheet.offsetHeight - 60 - down) / 110, 0), 1)));
}

/** The finger's hold goes, and the tray slides on from where it left it (tray.css). */
function letGo(sheet: HTMLElement) {
	sheet.getBoundingClientRect();
	delete sheet.dataset.dragging;
	sheet.style.transform = '';
	sheet.style.removeProperty('--risen');
	shadeOf(sheet)?.style.removeProperty('opacity');
}

/** From the moment a pull takes the lip, Home is behind the tray, as it is once the tray is open: no press, key or scroll
 * reaches it, so nothing can be sent from under a sheet on its way up. Returns what gives it back. */
function cover(sheet: HTMLElement) {
	const shade = shadeOf(sheet);
	const stop = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
	const kinds = ['keydown', 'beforeinput', 'wheel', 'touchmove'];
	shade?.setAttribute('data-held', '');
	for (const kind of kinds) window.addEventListener(kind, stop, { capture: true, passive: false });
	return () => {
		shade?.removeAttribute('data-held');
		for (const kind of kinds) window.removeEventListener(kind, stop, { capture: true });
	};
}

const shadeOf = (sheet: HTMLElement) => sheet.parentElement?.querySelector<HTMLElement>('.tray-shade');

/** The lip is the top of the tray: a finger that pulls it brings the whole tray up with it. On release a pull past a quarter of
 * the tray, or a quick flick up, opens it from where the finger left it, and a short one lets it sink back (tray.css). */
function usePullUp(dialog: { current: HTMLDialogElement | null }, open: () => void) {
	const drag = useRef<{ id: number; y: number; lastY: number; lastT: number; speed: number; moved: boolean; from: number }>(undefined);
	/** Where the tray stands when it is shut. */
	const shut = useRef(0);
	/** The click that ends a pull is not a tap. */
	const pulled = useRef(false);
	const uncover = useRef<() => void>(undefined);
	useEffect(() => () => uncover.current?.(), []);
	const release = (event: PointerEvent, decide: boolean) => {
		const now = drag.current;
		const sheet = dialog.current;
		if (!now || now.id !== event.pointerId || !sheet) return;
		drag.current = undefined;
		if (!now.moved) return;
		uncover.current?.();
		pulled.current = true;
		const speed = event.timeStamp - now.lastT > 80 ? 0 : now.speed;
		if (decide && onHome() && (now.y - event.clientY > sheet.offsetHeight / 4 || speed < -0.4)) open();
		letGo(sheet);
	};
	return {
		onClick(event: MouseEvent) { if (!pulled.current || event.detail === 0) open(); pulled.current = false; },
		onPointerDown(event: PointerEvent<HTMLElement>) {
			pulled.current = false;
			if (drag.current || event.button !== 0) return;
			drag.current = { id: event.pointerId, y: event.clientY, lastY: event.clientY, lastT: event.timeStamp, speed: 0, moved: false, from: 0 };
			// With a page in, only the lower part of the key is paper.
			const key = event.currentTarget;
			if (dialog.current) shut.current = dialog.current.offsetHeight - key.offsetHeight + parseFloat(getComputedStyle(key, '::after').top);
			event.currentTarget.setPointerCapture(event.pointerId);
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			const now = drag.current;
			const sheet = dialog.current;
			if (!now || now.id !== event.pointerId || !sheet) return;
			const up = now.y - event.clientY;
			if (!now.moved && Math.abs(up) < 6) return;
			if (!now.moved) {
				now.from = catchIt(sheet);
				now.moved = true;
				uncover.current = cover(sheet);
			}
			const dt = event.timeStamp - now.lastT;
			if (dt > 0) now.speed = (event.clientY - now.lastY) / dt;
			now.lastY = event.clientY;
			now.lastT = event.timeStamp;
			// Reduce Motion: the pull is measured, and the tray fades in on release.
			if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
			carry(sheet, Math.min(now.from - up, shut.current));
		},
		onPointerUp(event: PointerEvent<HTMLElement>) { release(event, true); },
		onPointerCancel(event: PointerEvent<HTMLElement>) { release(event, false); },
		onLostPointerCapture(event: PointerEvent<HTMLElement>) { release(event, false); },
	};
}

/** The head carries the tray: while a finger holds it the tray is the finger, with a little give past fully open. On
 * release a long pull or a quick flick shuts it, from where the finger left it (tray.css finishes the slide). On the short
 * sheet the head is the lip, so a tap shuts it as a tap opened it. */
function usePullDown(dialog: { current: HTMLDialogElement | null }, close: () => void, tapShuts: boolean) {
	/** The click that ends a pull is not a tap. */
	const pulled = useRef(false);
	const drag = useRef<{ id: number; y: number; lastY: number; lastT: number; speed: number; moved: boolean; from: number }>(undefined);
	const release = (event: PointerEvent, decide: boolean) => {
		const now = drag.current;
		const sheet = dialog.current;
		if (!now || now.id !== event.pointerId || !sheet) return;
		drag.current = undefined;
		if (!now.moved) return;
		pulled.current = true;
		// A finger that rested before lifting carries no flick.
		const speed = event.timeStamp - now.lastT > 80 ? 0 : now.speed;
		if (decide && (event.clientY - now.y > sheet.offsetHeight / 3 || speed > 0.4)) close();
		letGo(sheet);
	};
	return {
		onClick() { if (tapShuts && !pulled.current) close(); },
		onPointerDown(event: PointerEvent<HTMLElement>) {
			pulled.current = false;
			if (drag.current || event.button !== 0 || (event.target instanceof Element && event.target.closest('button'))) return;
			drag.current = { id: event.pointerId, y: event.clientY, lastY: event.clientY, lastT: event.timeStamp, speed: 0, moved: false, from: 0 };
			event.currentTarget.setPointerCapture(event.pointerId);
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			const now = drag.current;
			const sheet = dialog.current;
			if (!now || now.id !== event.pointerId || !sheet) return;
			const dy = event.clientY - now.y;
			if (!now.moved && Math.abs(dy) < 6) return;
			if (!now.moved) {
				now.from = catchIt(sheet);
				now.moved = true;
			}
			const dt = event.timeStamp - now.lastT;
			if (dt > 0) now.speed = (event.clientY - now.lastY) / dt;
			now.lastY = event.clientY;
			now.lastT = event.timeStamp;
			// Reduce Motion: the pull is measured and the tray stays where it is.
			if (!matchMedia('(prefers-reduced-motion: reduce)').matches) carry(sheet, now.from + dy);
		},
		onPointerUp(event: PointerEvent<HTMLElement>) { release(event, true); },
		onPointerCancel(event: PointerEvent<HTMLElement>) { release(event, false); },
		onLostPointerCapture(event: PointerEvent<HTMLElement>) { release(event, false); },
	};
}
