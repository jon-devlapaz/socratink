import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { checkTrayOwner } from './client/tray-owner.ts';
import { describeFile, tray, type TrayThing } from './client/tray.ts';

/** The tray at the foot of Home (DESIGN-SYSTEM.md, "The tray"): where a learner's own page, file or words come in. Nothing
 * reads it yet, and it says so. On Begin its lip stands at the foot of the page; on Home with the cards the foot holds
 * the composer's drawer, so `TrayKey` beside the writing field opens the same tray. */

const openEvent = 'socratink:open-tray';
/** Home, not a map's own screens (discovery.tsx sets these). */
const onHome = () => document.body.matches('.conversation-empty.discovery-on:not(.discovery-deep)');
/** Another sheet (the menu, Settings) is over Home: a file let go there does nothing. */
const underSheet = () => Boolean(document.querySelector('[role="dialog"][data-state="open"]'));
const nameOf = (thing: TrayThing) => thing.kind === 'file' ? thing.file.name : 'Your words';

const sheetIcon = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 3.5h7.8l3.7 3.7v13.3H6.5zM14 3.5v4h4M12.2 11v5.5M9.5 13.75H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** The tray as it may be shown: covered, it says nothing about what is in it. */
function useTray() {
	const { thing, covered, ...rest } = useSyncExternalStore(tray.subscribe, tray.read);
	return { ...rest, covered, thing: covered ? undefined : thing };
}

/** The way into the tray from inside the composer (tray.css shows it on Home with the cards only). */
export function TrayKey() {
	const { thing, ready } = useTray();
	return (
		<Button size="icon" variant="ghost" className="tray-open" type="button" disabled={!ready} aria-haspopup="dialog" data-full={thing ? '' : undefined}
			aria-label={thing ? `Your pages: ${nameOf(thing)}` : 'Add a file, photo or text'}
			onClick={() => window.dispatchEvent(new Event(openEvent))}>
			{sheetIcon}
		</Button>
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
	const { thing, draft, ready, covered, unkept } = useTray();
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

	function put(file: File) {
		if (!tray.read().ready) return;
		if (tray.read().thing) { setError('Take this out first. It holds one thing at a time.'); return; }
		if (!file.size) { setError('That file is empty. Try another one.'); return; }
		setError('');
		setWriting(false);
		tray.putFile(file);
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
			else if (file) put(file);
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
								<p role="status">{covered === 'failed' ? 'Socratink couldn’t check who’s here. What’s in your tray is safe.' : 'One moment.'}</p>
							</div>
							{covered === 'failed' && <div className="tray-actions"><button type="button" className="tray-key" onClick={() => void checkTrayOwner()}>Try again</button></div>}
						</>
					) : writing && !thing ? (
						<>
							<textarea autoFocus className="tray-words" aria-label="The words you’re studying" placeholder="Paste a page or a section here"
								value={draft} onChange={(event) => tray.write(event.target.value)} />
							<div className="tray-actions">
								<button type="button" className="discovery-primary" disabled={!draft.trim()}
									onClick={() => { tray.putWords(); setWriting(false); requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>('.tray-actions button')?.focus()); }}>
									Add it
								</button>
								<button type="button" className="discovery-quiet" onClick={() => setWriting(false)}>Back</button>
							</div>
						</>
					) : (
						<>
							<div className="tray-well">
								{thing ? <Sheet thing={thing} /> : <p>{over ? 'Let go to lay it here.' : 'A chapter, a syllabus, a photo of your notes.'}</p>}
							</div>
							<div className="tray-actions">
								{thing ? <button type="button" className="tray-key" onClick={takeOut}>Take it out</button> : (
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
						Only in this tab. Nothing is uploaded, and the tutor can’t use it yet.{thing?.kind === 'file' && ' Starting a topic takes the file out.'}
						{unkept && ' This browser couldn’t keep these words. Starting a topic takes them out.'}
					</p>
				</div>
				<input ref={picker} type="file" hidden aria-label="A file you’re studying"
					onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) put(file); }} />
				<p className="sr-only" role="status">{thing ? `In your pages: ${nameOf(thing)}` : ''}</p>
			</dialog>
		</>
	);
}

/** The thing itself, as a sheet of paper lying in the tray. */
function Sheet({ thing }: { thing: TrayThing }) {
	const [broken, setBroken] = useState(false);
	if (thing.kind === 'words') return <div className="tray-sheet"><p className="tray-sheet-words">{thing.text.replace(/^\s*\n/, '').slice(0, 600)}</p></div>;
	// A photo the browser can't draw (HEIC outside Safari) is still in the tray: it shows by its name alone.
	return (
		<div className="tray-sheet">
			{thing.preview && !broken && <img src={thing.preview} alt="" onError={() => setBroken(true)} />}
			<strong>{thing.file.name}</strong>
			<span>{describeFile(thing.file)}</span>
		</div>
	);
}

/** The tray's lip at the foot of Begin: a bare bevel, named only for a screen reader. With something in it, the paper's edge stands up behind the lip. */
function TrayLip({ thing, ready, onOpen }: { thing?: TrayThing; ready?: boolean; onOpen: () => void }) {
	const from = useRef<number>(undefined);
	return (
		<div className="tray-lip" data-full={thing ? '' : undefined}>
			<span className="tray-peek" aria-hidden="true" />
			<button type="button" disabled={!ready} aria-haspopup="dialog" onClick={onOpen}
				onPointerDown={(event) => { from.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
				onPointerMove={(event) => { if (from.current !== undefined && from.current - event.clientY > 12) { from.current = undefined; onOpen(); } }}
				onPointerUp={() => { from.current = undefined; }} onPointerCancel={() => { from.current = undefined; }}>
				<span className="sr-only">{thing ? `Your pages: ${nameOf(thing)}` : 'Add a file, photo or text'}</span>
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
