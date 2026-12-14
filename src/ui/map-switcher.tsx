import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DialogTitle } from '@/components/ui/dialog';
import { mapProgress, otherMaps, type MapListing } from '../learning/skill-map-view.ts';
import { fetchMapList } from './client/skill-map.ts';

type ListState = { kind: 'loading' | 'error' } | { kind: 'loaded'; maps: MapListing[] };

/** The map page's title as a switcher (map consolidation PR 4, 2026-12-11): tap it to see your other maps and
 * open one in place, add one from the library on Home (PR 6), with Your maps (archived maps) one tap further.
 * Escape closes the list and keeps the page open. */
export function MapSwitcher({ title, openId, onSwitch, onMaps, onLibrary, children }: { title: string; openId?: string;
	onSwitch: (id: string) => void; onMaps: () => void;
	/** Home's question cards; none while the library is off. */
	onLibrary?: () => void;
	/** The head's other controls, which sit beside the title and above the list. */
	children: ReactNode }) {
	const [open, setOpen] = useState(false);
	const [list, setList] = useState<ListState>({ kind: 'loading' });
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (!open) return;
		let current = true;
		setList({ kind: 'loading' });
		void fetchMapList().then(
			(maps) => { if (current) setList({ kind: 'loaded', maps }); },
			() => { if (current) setList({ kind: 'error' }); },
		);
		const close = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			setOpen(false);
			button.current?.focus();
		};
		document.addEventListener('keydown', close);
		return () => { current = false; document.removeEventListener('keydown', close); };
	}, [open]);
	const others = list.kind === 'loaded' ? otherMaps(list.maps, openId) : [];
	return (
		<>
			<DialogTitle>
				<button ref={button} type="button" id="skill-map-switch" className="skill-map-switch" aria-expanded={open}
					aria-controls="skill-map-switcher" onClick={() => setOpen((value) => !value)}>
					<span className="skill-map-switch-title">{title}</span>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
				</button>
			</DialogTitle>
			{children}
			{open && (
				<nav id="skill-map-switcher" className="skill-map-switcher" aria-label="Your maps">
					{list.kind === 'loading' && <p className="skill-map-quiet" role="status">Loading your maps…</p>}
					{list.kind === 'error' && <p className="skill-map-quiet" role="status">Your other maps could not load.</p>}
					{list.kind === 'loaded' && (others.length === 0
						? <p className="skill-map-quiet">No other maps yet.</p>
						: (
							<ul className="skill-map-switch-list">
								{others.map((map) => (
									<li key={map.id}>
										<button type="button" className="skill-map-switch-map" onClick={() => { setOpen(false); onSwitch(map.id); }}>
											<span className="skill-map-switch-name">{map.title}</span>
											<span className="skill-map-quiet">{mapProgress(map)}</span>
										</button>
									</li>
								))}
							</ul>
						))}
					{onLibrary && <button type="button" className="skill-map-all" id="skill-map-library" onClick={onLibrary}>Add from the library</button>}
					<button type="button" className="skill-map-all" id="skill-map-all" onClick={onMaps}>Your maps</button>
				</nav>
			)}
		</>
	);
}
