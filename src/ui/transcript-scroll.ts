const liveEdgePx = 48;
const fadePx = 40;
const fadeRevealPx = 96;
/** As the question card's set-down (transcript.css card-deal): what stands above it glides in the same time. */
const glideMs = 220;
const glideEase = 'cubic-bezier(0.23, 1, 0.32, 1)';

type TranscriptScroll = {
	followCurrentStep(): void;
	pinCurrentStart(): void;
	scrollToStart(): void;
	/** Paints in place. A learner following the conversation lands on the
	 * current turn's start, or on the live edge when they were reading it there.
	 * Neither landing scrolls the current step's start out of view. `deals` marks the paint that shows a reply
	 * that just landed live, which may set its question card down. */
	hold(mutate: () => void | Promise<void>, landing?: 'start' | 'live-edge', deals?: boolean): Promise<void>;
	/** Live content grew: the view follows it only while the learner follows it, and only
	 * until the current step's start would leave the view. */
	grow(mutate: () => void): void;
	stopFollowing(): void;
};

export function attachTranscriptScroll(card: HTMLElement): TranscriptScroll {
	const scroller = requireChild<HTMLElement>(card, '.active-scroll');
	const jumpButton = requireChild<HTMLButtonElement>(card, '#jump-latest');
	const activeTurn = requireChild<HTMLElement>(card, '#active-turn');
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	let following = true;
	let ignoreScroll = 0;
	/** Page rooms only: the learner has moved the view since they sent, or since it was restored, so nothing moves it for them. */
	let moved = false;
	/** Where the view was last put, to tell the learner's own scroll from ours. */
	let placed = 0;

	function atLiveEdge(): boolean {
		return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= liveEdgePx;
	}

	function canScroll(): boolean {
		return scroller.scrollHeight > scroller.clientHeight + 1;
	}

	function syncJump() {
		jumpButton.hidden = !(canScroll() && !following && !atLiveEdge());
	}

	function syncFade() {
		const max = scroller.scrollHeight - scroller.clientHeight;
		if (max <= 1) {
			scroller.style.setProperty('--scroll-fade-t', '0px');
			scroller.style.setProperty('--scroll-fade-b', '0px');
			scroller.classList.remove('is-fading-top', 'is-fading-bottom');
			return;
		}
		const top = Math.min(fadePx, (scroller.scrollTop / fadeRevealPx) * fadePx);
		const bottom = Math.min(fadePx, ((max - scroller.scrollTop) / fadeRevealPx) * fadePx);
		scroller.style.setProperty('--scroll-fade-t', `${Math.round(top)}px`);
		scroller.style.setProperty('--scroll-fade-b', `${Math.round(bottom)}px`);
		scroller.classList.toggle('is-fading-top', top >= 1);
		scroller.classList.toggle('is-fading-bottom', bottom >= 1);
	}

	function syncChrome() {
		syncJump();
		syncFade();
	}

	function withProgrammaticScroll(run: () => void) {
		ignoreScroll += 1;
		run();
		placed = scroller.scrollTop;
		syncFade();
		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				ignoreScroll = Math.max(0, ignoreScroll - 1);
				syncChrome();
			});
		});
	}

	/** The scroll position that puts a turn's first line just below the top fade (#240). */
	function startOf(turn: HTMLElement): number {
		return scroller.scrollTop + turn.getBoundingClientRect().top - scroller.getBoundingClientRect().top - fadePx;
	}

	/** The first turn of the current step. Once the learner sends, their words and the reply on its way are the
	 * step, so the question they answer may scroll up: on a short phone the sent words waited below the fold, under
	 * Latest (expensive audit, 2026-12-14). A reply or an error closes that step, as splitCurrentTurns has it. */
	function stepStart(): HTMLElement | undefined {
		const turns = [...activeTurn.querySelectorAll<HTMLElement>(':scope > .turn')];
		const answered = turns.findLastIndex((turn) => turn.matches('.assistant, .error'));
		return turns.slice(answered + 1).find((turn) => turn.matches('.you')) ?? turns[0];
	}

	function pageEnding(): HTMLElement | null {
		return activeTurn.querySelector<HTMLElement>(':scope > .turn[data-ending]');
	}

	/** A page room's reply is on its way, or its ending is here. */
	function pageRoomReply(): boolean {
		return Boolean(activeTurn.querySelector(':scope > .turn:is([data-page-room], [data-ending])'));
	}

	/** Where the current step rests: its first line at the top. The ending of a room from the learner's own page rests on
	 * its last line instead, so "Open your map" shows, but never past the start of the tutor's reply (dogfood, 2026-12-24). */
	function restOf(step: HTMLElement): number {
		const start = Math.max(0, startOf(step));
		const ending = pageEnding();
		return ending ? Math.max(start, Math.min(startOf(ending), scroller.scrollHeight - scroller.clientHeight)) : start;
	}

	/** Puts the start of the current step at the top. After a reply (offerRest), a step longer
	 * than the view leaves the learner off the live edge, so Jump to latest offers the rest (#240).
	 * A restore keeps Jump hidden, as before. `floor` is the highest place it may go. */
	function pinCurrentStart(offerRest = false, floor = 0) {
		following = true;
		const anchor = stepStart();
		if (!anchor) {
			// A room's opening before the first answer has no turn yet, and its question comes last. Taller than the
			// view (Safari on an iPhone), it keeps its title and lesson in view, and Latest says the question is below
			// (expensive audit 1b, Jon's pick, 2026-12-14).
			if (activeTurn.querySelector(':scope > .room-opening') && canScroll() && !atLiveEdge()) following = false;
			syncChrome();
			return;
		}
		const start = Math.max(floor, restOf(anchor));
		if (offerRest && start < scroller.scrollHeight - scroller.clientHeight - liveEdgePx) following = false;
		withProgrammaticScroll(() => {
			scroller.scrollTop = start;
		});
	}

	/** Follows new words down, but never past the start of the current step.
	 * A step longer than the view stops with its start in view; Jump to latest offers the rest (#240). */
	function followCurrentStep() {
		following = true;
		const anchor = stepStart();
		const bottom = scroller.scrollHeight - scroller.clientHeight;
		const limit = anchor ? Math.max(0, startOf(anchor)) : bottom;
		if (limit < bottom - liveEdgePx) following = false;
		withProgrammaticScroll(() => {
			scroller.scrollTop = Math.min(bottom, limit);
		});
	}

	function followLiveEdge() {
		following = true;
		withProgrammaticScroll(() => {
			scroller.scrollTop = scroller.scrollHeight;
		});
	}

	function scrollToStart() {
		moved = true;
		following = false;
		withProgrammaticScroll(() => {
			scroller.scrollTop = 0;
		});
	}

	function stopFollowing() {
		if (!following) {
			syncChrome();
			return;
		}
		following = false;
		syncChrome();
	}

	type Places = { tops: Map<Element, number>; streamed?: number };

	/** Where each turn of the current step and the reply's streamed words stand just before a live reply settles. */
	function placesBeforeDeal(): Places {
		const tops = new Map<Element, number>();
		for (const node of activeTurn.children) tops.set(node, node.getBoundingClientRect().top);
		const streamed = activeTurn.querySelector(':scope > .turn.pending > .turn-markdown:not([hidden])');
		return { tops, streamed: streamed?.getBoundingClientRect().top };
	}

	/** A settled reply's question is a taller card than its streamed line, so all above it moved up at once: the
	 * learner's words and the tutor's lead-in jumped up to 190px in one frame on a phone (expensive audit,
	 * 2026-12-14). As the card is set down, they glide from where they stood to their new place instead (FLIP).
	 * Nothing from the card's top down moves, so the step still rests on the composer. */
	function glideAboveCard({ tops, streamed }: Places) {
		const reply = activeTurn.querySelector(':scope > .turn.dealt');
		const markdown = reply?.querySelector(':scope > .turn-markdown');
		if (!reply || !markdown?.querySelector(':scope > .turn-question')) return;
		const shift = (node: Element, from: number | undefined) => from === undefined ? 0 : from - node.getBoundingClientRect().top;
		const turns = [...activeTurn.children];
		const above = turns.slice(0, turns.indexOf(reply)).map((node) => [node, shift(node, tops.get(node))] as const);
		// A reply that never streamed has no place yet: its lead-in comes with the learner's words, as one piece.
		const leadShift = streamed === undefined ? above.at(-1)?.[1] ?? 0 : shift(markdown, streamed);
		const lead = [...markdown.children].filter((node) => !node.matches('.turn-question')).map((node) => [node, leadShift] as const);
		for (const [node, by] of [...above, ...lead]) {
			if (Math.abs(by) < 1) continue;
			node.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: glideMs, easing: glideEase });
		}
	}

	/** Holds what the learner reads where it is while `mutate` paints. A page room's ending lands instead, if they have not moved. */
	async function preserveAround(mutate: () => void | Promise<void>) {
		if (scroller.scrollTop <= 1) {
			await mutate();
			if (!moved && pageEnding()) pinCurrentStart(true);
			else syncChrome();
			return;
		}
		// Hold the step the learner is reading, not the box around it: when a reply settles, the step before it
		// moves to Earlier steps, so the box keeps its top while every line in it jumps up by that step's height.
		// A reply taller than the view lost its own start that way (learner audit, 2026-12-14). Places are measured
		// from the reading box's top, which the Earlier steps row moves as it appears.
		const step = stepStart();
		const within = (node: Element) => node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
		const before = { step: step && within(step), box: within(activeTurn), seen: step?.getBoundingClientRect().top };
		await mutate();
		const ending = pageEnding();
		if (ending && !moved) return pinCurrentStart(true);
		const held = step?.isConnected && before.step !== undefined ? step : undefined;
		withProgrammaticScroll(() => {
			// A start that was in view stays in view; one the learner scrolled past keeps its distance.
			// A page room's ending holds it exactly, on the screen.
			if (held && ending) scroller.scrollTop += held.getBoundingClientRect().top - before.seen!;
			else if (held && before.step! >= 0) scroller.scrollTop = Math.min(scroller.scrollTop + within(held) - before.step!, Math.max(0, startOf(held)));
			else scroller.scrollTop += held ? within(held) - before.step! : within(activeTurn) - before.box;
		});
		// With nothing left above it, the step rests a few px from where the fade held it: it glides there.
		const drift = held ? held.getBoundingClientRect().top - before.seen! : 0;
		if (!reduceMotion && Math.abs(drift) >= 1) {
			activeTurn.animate([{ transform: `translateY(${-drift}px)` }, { transform: 'none' }], { duration: glideMs, easing: glideEase });
		}
	}

	scroller.addEventListener(
		'scroll',
		() => {
			syncFade();
			// Content that got shorter also pulls the view up, to its new end: that is not the learner.
			const pulled = scroller.scrollTop < placed && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1;
			if (Math.abs(scroller.scrollTop - placed) > 1 && !pulled) moved = true;
			if (ignoreScroll > 0) return;
			if (atLiveEdge()) {
				following = true;
				syncJump();
				return;
			}
			stopFollowing();
		},
		{ passive: true },
	);

	scroller.addEventListener(
		'wheel',
		(event) => {
			if (ignoreScroll > 0 || event.deltaY >= 0) return;
			stopFollowing();
		},
		{ passive: true },
	);

	for (const gesture of ['wheel', 'touchmove']) {
		scroller.addEventListener(gesture, () => { if (canScroll()) moved = true; }, { passive: true });
	}

	document.addEventListener('selectionchange', () => {
		const selection = document.getSelection();
		if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
		const node = selection.anchorNode;
		if (!node || !scroller.contains(node)) return;
		moved = true;
		stopFollowing();
	});

	jumpButton.addEventListener('click', () => {
		moved = true;
		followLiveEdge();
		if (!reduceMotion) jumpButton.blur();
	});

	new ResizeObserver(syncChrome).observe(scroller);
	// An ending's check line comes after its answer is graded, or after the map loads: land again, never higher, for a learner who has not moved.
	new ResizeObserver(() => {
		if (!moved && pageEnding()) pinCurrentStart(true, scroller.scrollTop);
	}).observe(activeTurn);

	return {
		followCurrentStep() {
			moved = false;
			followCurrentStep();
		},
		pinCurrentStart() {
			moved = false;
			pinCurrentStart();
		},
		scrollToStart,
		async hold(mutate, landing = 'start', deals = false) {
			// A learner who moved to the live edge of a page room still follows, but keeps their place.
			if (following && !(moved && pageRoomReply())) {
				// A reload sets nothing down, and Reduce Motion keeps the plain cut.
				const before = deals && !reduceMotion ? placesBeforeDeal() : undefined;
				await mutate();
				if (landing === 'live-edge' && !pageEnding()) followCurrentStep();
				else pinCurrentStart(true);
				if (before) glideAboveCard(before);
				return;
			}
			await preserveAround(mutate);
		},
		grow(mutate) {
			const atEdge = atLiveEdge();
			mutate();
			if (following && atEdge && !(moved && pageRoomReply())) {
				followCurrentStep();
				return;
			}
			following = false;
			syncChrome();
		},
		stopFollowing,
	};
}

function requireChild<T extends Element>(root: ParentNode, selector: string): T {
	const node = root.querySelector<T>(selector);
	if (!node) throw new Error(`Transcript scroll markup is missing ${selector}.`);
	return node;
}
