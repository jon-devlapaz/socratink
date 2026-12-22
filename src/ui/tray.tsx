import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { pageGoals, takeGoal } from './client/page-goals.ts';
import { checkTrayOwner } from './client/tray-owner.ts';
import { describeFile, isPartial, nameOf, onHome, partOf, tray, type TrayThing } from './client/tray.ts';

/** The tray at the foot of Home (DESIGN-SYSTEM.md, "The tray"): where a learner's own page, file or words come in. It
 * goes to the tutor with their first message (chat-surface.tsx). The + in the writing field opens it, and on Begin so does
 * its lip at the foot of the page. What lies in it stands up from the writing field as a tab. */

const openEvent = 'socratink:open-tray';
/** Another sheet (the menu, Settings) is over Home: a file let go there does nothing. */
const underSheet = () => Boolean(document.querySelector('[role="dialog"][data-state="open"]'));

export const sheetIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 3.5h7.8l3.7 3.7v13.3H6.5zM14 3.5v4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const plusIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
const crossIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
const openTray = () => window.dispatchEvent(new Event(openEvent));

/** The tray as it may be shown: covered, it says nothing about what is in it. */
function useTray() {
	const { thing, covered, ...rest } = useSyncExternalStore(tray.subscribe, tray.read);
	return { ...rest, covered, thing: covered ? undefined : thing, hidden: Boolean(covered && thing) };
}

/** The way into the tray from inside the writing field (tray.css shows it on Home only). */
export function TrayKey() {
	const { thing, ready } = useTray();
	return (
		<Button size="icon" variant="ghost" className="tray-open" type="button" disabled={!ready} aria-haspopup="dialog"
			aria-label={thing ? `Your pages: ${nameOf(thing)}` : 'Add pages'}
			onClick={openTray}>
			{plusIcon}
		</Button>
	);
}

/** What will go with the message, as a tab standing up from the writing field, with a way to open it and to take it out. */
export function TrayChip() {
	const { thing, reading, covered, hidden } = useTray();
	if (!thing && !reading && !hidden) return null;
	const name = reading ? `Reading ${reading}` : thing ? nameOf(thing) : covered === 'failed' ? 'Couldn’t check who’s here' : 'One moment';
	return (
		<div className="tray-chip">
			<button type="button" className="tray-chip-name" aria-haspopup="dialog" aria-label={thing ? `Open ${name}` : undefined} onClick={openTray}>
				{sheetIcon}<span>{name}</span>
			</button>
			{(thing || reading) && <button type="button" className="tray-chip-out" aria-label={`Take out ${thing ? name : reading}`}
				onClick={() => { tray.takeOut(); document.getElementById('message')?.focus(); }}>{crossIcon}</button>}
		</div>
	);
}

/** Under the writing field: the keys for the goal showing in it, which the page offers (page-goals.ts). */
export function TrayGoals() {
	const goals = useSyncExternalStore(pageGoals.subscribe, pageGoals.read);
	const goal = goals?.goals[goals.at];
	if (!goals) return null;
	const edit = () => {
		if (!goal) return;
		takeGoal(goal);
		document.getElementById('message')?.focus();
	};
	return (
		<div className="tray-goals">
			<p role="status" className={goal ? 'sr-only' : undefined}>
				{goal ? `Goal ${goals.at + 1} of ${goals.goals.length}: ${goal}` : goals.reading ? 'Reading it for goals' : 'No goals to suggest. Say it your own way.'}
			</p>
			{goal && <button type="button" className="discovery-quiet" onClick={edit}>Edit</button>}
			{goals.goals.length > 1 && <button type="button" className="discovery-quiet" onClick={() => pageGoals.turn(1)}>Another goal</button>}
		</div>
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
	const { thing, draft, ready, covered, unkept, reading } = useTray();
	const dialog = useRef<HTMLDialogElement>(null);
	const tapped = useRef(false);
	const title = useRef<HTMLHeadingElement>(null);
	const picker = useRef<HTMLInputElement>(null);
	const [writing, setWriting] = useState(false);
	const [error, setError] = useState('');
	/** A file is held over the page: the well says it can be let go. */
	const [over, setOver] = useState(false);

	/** The title takes focus, not Done: Safari draws a ring on a key it focuses itself, even after a tap. */
	const open = () => {
		if (dialog.current?.open || !tray.read().ready) return;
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

	const write = () => { setError(''); setWriting(true); };
	const takeOut = () => {
		setError('');
		tray.takeOut();
		if (thing?.kind === 'words') write();
		else { setWriting(false); requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>('.tray-actions button')?.focus()); }
	};

	return (
		<>
			<TrayLip thing={thing} ready={ready} onOpen={open} />
			<dialog ref={dialog} className="tray" aria-labelledby="tray-title" aria-describedby="tray-note" data-over={over ? '' : undefined}
				onPointerDownCapture={() => { tapped.current = true; }} onKeyDownCapture={() => { tapped.current = false; }}
				onClose={() => { setError(''); if (tapped.current) quietFocus(); }}
				onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
				<div className="tray-body">
					<div className="tray-head" {...usePullDown(dialog, close)}>
						<h2 id="tray-title" ref={title} tabIndex={-1}>Your pages</h2>
						<button type="button" className="tray-key" onClick={close}>Done</button>
					</div>
					{covered ? (
						<>
							<div className="tray-well">
								<p role="status">{covered === 'failed' ? 'Socratink couldn’t check who’s here. Your pages are safe.' : 'One moment.'}</p>
							</div>
							{covered === 'failed' && <div className="tray-actions"><button type="button" className="tray-key" onClick={() => void checkTrayOwner()}>Try again</button></div>}
						</>
					) : writing && !thing ? (
						<>
							<textarea autoFocus className="tray-words" aria-label="The words you’re studying" placeholder="Paste a page or a section here"
								value={draft} onChange={(event) => tray.write(event.target.value)} />
							<div className="tray-actions">
								<button type="button" className="discovery-primary" disabled={!draft.trim()}
									onClick={() => { tray.putWords(); setWriting(false); landed(); }}>
									Add text
								</button>
								<button type="button" className="discovery-quiet" onClick={() => setWriting(false)}>Back</button>
							</div>
						</>
					) : (
						<>
							<div className="tray-well">
								{thing ? <Sheet thing={thing} /> : <p role={reading ? 'status' : undefined}>{reading ? `Reading ${reading}` : over ? 'Let go to lay it here.' : 'A chapter, an article, your notes.'}</p>}
							</div>
							{thing && isPartial(thing) && <Part thing={thing} onStart={(from) => { if (thing.kind === 'file') void put(thing.file, from); }} />}
							<div className="tray-actions">
								{thing || reading ? <button type="button" className="tray-key" onClick={takeOut}>Take it out</button> : (
									<>
										<button type="button" className="discovery-primary" onClick={() => picker.current?.click()}>Choose a file</button>
										<button type="button" className="tray-key" onClick={write}>Paste words</button>
									</>
								)}
							</div>
						</>
					)}
					<p className="tray-error" role="alert">{error}</p>
					<p className="tray-note" id="tray-note">
						Socratink reads this now to suggest goals. The tutor gets it when you send, and can use it all through that chat.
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
			<p className="tray-sheet-words">{thing.text.replace(/^\s*\n/, '').slice(0, 600)}</p>
		</div>
	);
}

/** The tray's lip at the foot of Begin: a little bevel with two words on it. With something in it, the paper's edge stands up behind the lip. */
function TrayLip({ thing, ready, onOpen }: { thing?: TrayThing; ready?: boolean; onOpen: () => void }) {
	const from = useRef<number>(undefined);
	return (
		<div className="tray-lip" data-full={thing ? '' : undefined}>
			<span className="tray-peek" aria-hidden="true" />
			<button type="button" disabled={!ready} aria-haspopup="dialog" onClick={onOpen}
				onPointerDown={(event) => { from.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
				onPointerMove={(event) => { if (from.current !== undefined && from.current - event.clientY > 12) { from.current = undefined; onOpen(); } }}
				onPointerUp={() => { from.current = undefined; }} onPointerCancel={() => { from.current = undefined; }}>
				<span>{thing ? `Your pages: ${nameOf(thing)}` : 'Add pages'}</span>
			</button>
		</div>
	);
}

/** The head carries the tray: while a finger holds it the tray is the finger, with a little give past fully open. On
 * release a long pull or a quick flick shuts it, from where the finger left it (tray.css finishes the slide). */
function usePullDown(dialog: { current: HTMLDialogElement | null }, close: () => void) {
	const drag = useRef<{ id: number; y: number; lastY: number; lastT: number; speed: number; moved: boolean }>(undefined);
	const release = (event: PointerEvent, decide: boolean) => {
		const now = drag.current;
		const sheet = dialog.current;
		if (!now || now.id !== event.pointerId || !sheet) return;
		drag.current = undefined;
		delete sheet.dataset.dragging;
		sheet.style.transform = '';
		if (!decide || !now.moved) return;
		// A finger that rested before lifting carries no flick.
		const speed = event.timeStamp - now.lastT > 80 ? 0 : now.speed;
		if (event.clientY - now.y > sheet.offsetHeight / 3 || speed > 0.4) close();
	};
	return {
		onPointerDown(event: PointerEvent<HTMLElement>) {
			if (drag.current || event.button !== 0 || (event.target instanceof Element && event.target.closest('button'))) return;
			drag.current = { id: event.pointerId, y: event.clientY, lastY: event.clientY, lastT: event.timeStamp, speed: 0, moved: false };
			event.currentTarget.setPointerCapture(event.pointerId);
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			const now = drag.current;
			const sheet = dialog.current;
			if (!now || now.id !== event.pointerId || !sheet) return;
			const dy = event.clientY - now.y;
			if (!now.moved && Math.abs(dy) < 6) return;
			now.moved = true;
			sheet.dataset.dragging = '';
			const dt = event.timeStamp - now.lastT;
			if (dt > 0) now.speed = (event.clientY - now.lastY) / dt;
			now.lastY = event.clientY;
			now.lastT = event.timeStamp;
			// Reduce Motion: the pull is measured and the tray stays where it is.
			if (!matchMedia('(prefers-reduced-motion: reduce)').matches) sheet.style.transform = `translateY(${dy < 0 ? dy * 0.12 : dy}px)`;
		},
		onPointerUp(event: PointerEvent<HTMLElement>) { release(event, true); },
		onPointerCancel(event: PointerEvent<HTMLElement>) { release(event, false); },
	};
}
