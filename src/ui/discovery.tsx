import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { appConfig } from '../config/app.config.ts';
import { readBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';
import { pageGoals } from './client/page-goals.ts';
import { tray } from './client/tray.ts';

type DiscoveryProps = {
	/** The next step of a learner who has work (home-next.tsx): one line under the writing box. */
	next?: ReactNode;
	/** The way to Your maps, for a learner who has maps. */
	maps?: { ready: number; onOpen: (link: HTMLElement) => void };
};

const homePlaceholder = 'I’m trying to understand why prices rise…';
/** With the learner's page in the tray: not a summary of it, the part they are stuck on. */
const pagePlaceholder = 'What doesn’t make sense yet?';
/** Told when Home shows. */
export const homeScreenEvent = 'socratink:home-screen';

/** Home: a learner says what they would like to understand, with a page of their own or without one (Jon, 2026-12-31: no
 * library). The heading stands over the composer, which is the real one in the dock (begin.css brings it up under them).
 * A learner who has work gets the same page: their next step is one line under the box, in place of the line that says
 * what Socratink does. The underline draws itself once on a device, and just stands there after: it is marked when it has
 * drawn, since Home can load hidden under a chat. Shown only while the conversation is empty (discovery.css). */
export function Discovery({ next, maps }: DiscoveryProps) {
	useEffect(() => {
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		const before = input?.placeholder;
		if (input) {
			input.dataset.homePlaceholder = homePlaceholder;
			if (document.body.classList.contains('conversation-empty')) input.placeholder = homePlaceholder;
		}
		document.body.classList.add('discovery-on', 'discovery-begin');
		window.dispatchEvent(new Event(homeScreenEvent));
		return () => {
			document.body.classList.remove('discovery-on', 'discovery-begin');
			if (input) {
				const shown = input.dataset.homePlaceholder;
				delete input.dataset.homePlaceholder;
				if (input.placeholder === shown && before) input.placeholder = before;
			}
		};
	}, []);
	const goal = useSyncExternalStore(pageGoals.subscribe, pageGoals.current);
	/** Safari does not make the field tall enough for faint words that run over several lines, so a goal is measured as written words are. */
	useLayoutEffect(() => {
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!input || !goal) return;
		// The same goal by hand (hand-goal.tsx) can take more lines than it does in type.
		const hand = document.querySelector<HTMLElement>('.hand-goal');
		const fit = () => {
			input.style.minHeight = '';
			if (input.value) return;
			const twin = input.cloneNode() as HTMLTextAreaElement;
			twin.value = goal;
			// Goals can't be scrolled to, so the field's own limit doesn't hold for them.
			twin.style.maxHeight = 'none';
			input.after(twin);
			const { paddingTop, paddingBottom } = getComputedStyle(input);
			const height = Math.max(twin.getBoundingClientRect().height, (hand?.offsetHeight ?? 0) + parseFloat(paddingTop) + parseFloat(paddingBottom));
			twin.remove();
			if (height > input.getBoundingClientRect().height) input.style.minHeight = `${height}px`;
		};
		fit();
		input.addEventListener('input', fit);
		window.addEventListener('resize', fit);
		// The row of controls is inset by the text size, so it changes width when the text grows, even though the window does not.
		const controls = document.querySelector('.composer-footer');
		let frame = 0;
		const larger = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(fit);
		});
		if (controls) larger.observe(controls);
		if (hand) larger.observe(hand);
		return () => {
			larger.disconnect();
			cancelAnimationFrame(frame);
			input.style.minHeight = '';
			input.removeEventListener('input', fit);
			window.removeEventListener('resize', fit);
		};
	}, [goal]);
	const hasPage = useSyncExternalStore(tray.subscribe, () => Boolean(tray.read().thing || tray.read().reading));
	useEffect(() => {
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!input) return;
		const words = goal ?? (hasPage ? pagePlaceholder : homePlaceholder);
		input.dataset.homePlaceholder = words;
		if (!document.body.classList.contains('conversation-empty')) return;
		input.placeholder = words;
	}, [hasPage, goal]);
	const [slot, setSlot] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => { setSlot(document.getElementById('home-shelf')); }, []);
	const [draws] = useState(() => !readBrowserStorage(appConfig.beginDrawnStorageKey).value);
	return (
		<section className="discovery discovery-begin" aria-labelledby="discovery-title">
			<h1 id="discovery-title" className="begin-title">
				What would you like to <span className="begin-ink" data-draws={draws || undefined}>understand?<svg viewBox="0 0 145 10" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M2 7Q51 1 143 5" onAnimationEnd={() => writeBrowserStorage(appConfig.beginDrawnStorageKey, '1')} /></svg></span>
			</h1>
			{!next && <p className="begin-line">Say it however it comes out. Socratink asks, you answer, and it teaches what you miss.</p>}
			{slot && createPortal(
				<>
					{next}
					{maps && <div className="begin-shelf-head">
						<Button variant="ghost" className="discovery-quiet begin-maps" type="button" onClick={(event) => maps.onOpen(event.currentTarget)}>
							Your maps{maps.ready > 1 && ` · ${maps.ready} ready`}
						</Button>
					</div>}
				</>,
				slot,
			)}
		</section>
	);
}
