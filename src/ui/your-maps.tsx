import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { MapListing } from '../learning/skill-map-view.ts';
import { fetchMapList } from './client/skill-map.ts';
import { usedLabel } from './history.tsx';

type MapsState = { kind: 'loading' | 'error' } | { kind: 'loaded'; maps: MapListing[] };

type YourMapsProps = { open: boolean; onClose: () => void; onCloseFocus: () => void; onSelect: (id: string) => void };

/** "Your maps" (saved maps, slice A): every skill map the learner owns, laid out like History. */
export function YourMapsDialog({ open, onClose, onCloseFocus, onSelect }: YourMapsProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="maps-dialog" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}>
				<MapList onClose={onClose} onSelect={onSelect} />
			</DialogContent>
		</Dialog>
	);
}

function MapList({ onClose, onSelect }: Pick<YourMapsProps, 'onClose' | 'onSelect'>) {
	const [state, setState] = useState<MapsState>({ kind: 'loading' });
	const [attempt, setAttempt] = useState(0);
	const retry = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let current = true;
		void fetchMapList().then(
			(maps) => { if (current) setState({ kind: 'loaded', maps }); },
			() => { if (current) setState({ kind: 'error' }); },
		);
		return () => { current = false; };
	}, [attempt]);
	useEffect(() => {
		if (state.kind === 'error') retry.current?.focus();
	}, [state]);
	const empty = state.kind === 'loaded' && state.maps.length === 0;
	return (
		<div className="history-page">
			<div className="history-head">
				<DialogTitle>Your maps</DialogTitle>
				<Button id="maps-close" type="button" variant="secondary" onClick={onClose}>Back to conversation</Button>
			</div>
			<DialogDescription id={empty ? 'maps-empty' : undefined} className="history-note">
				{empty ? 'Your maps appear here after the tutor draws one.' : 'Each map you have drawn. Choose one to open it.'}
			</DialogDescription>
			{state.kind === 'loading' && <p id="maps-status" role="status">Loading…</p>}
			{state.kind === 'error' && (
				<>
					<p id="maps-status" role="status">Your maps could not load. Check your connection and try again.</p>
					<Button ref={retry} id="maps-retry" type="button" variant="secondary"
						onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>
						Try again
					</Button>
				</>
			)}
			{state.kind === 'loaded' && state.maps.length > 0 && (
				<ol id="maps-list" aria-label="Your maps">
					{state.maps.map((map) => (
						<li key={map.id}>
							<Button variant="ghost" onClick={() => onSelect(map.id)}>
								<span className="maps-text">
									<span className="maps-title">{map.title}</span>
									{/* No "0 of 5 rooms cleared" after a first session: rooms clear only across days, so lead with the size. */}
									<span className="maps-progress">{map.cleared === 0 ? `${map.rooms} rooms` : `${map.cleared} of ${map.rooms} rooms cleared`}</span>
								</span>
								<time className="history-when" dateTime={map.lastActiveAt}>{usedLabel(map.lastActiveAt)}</time>
							</Button>
						</li>
					))}
				</ol>
			)}
		</div>
	);
}
