import { useEffect, useRef, useState } from 'react';

/** A short tutor note written by hand (Tegaki, Caveat strokes). The words show as plain text first, then the pen
 * writes them once when the code loads; Reduce Motion shows them written at once. Tegaki keeps the words as real,
 * unseen text under its drawing, so screen readers and copy still get them once. Tegaki loads only when a note is
 * shown, so it stays out of the first page load. React never puts children in the pen's own span. */
export function HandNote({ text }: { text: string }) {
	const pen = useRef<HTMLSpanElement>(null);
	const [inked, setInked] = useState(false);
	useEffect(() => {
		let engine: { destroy(): void } | undefined;
		let gone = false;
		void Promise.all([import('tegaki/core'), import('tegaki/fonts/caveat')]).then(([{ TegakiEngine }, { default: font }]) => {
			if (gone || !pen.current) return;
			engine = new TegakiEngine(pen.current, {
				text, font, pressure: 0.6, seed: 7, reducedMotion: 'user',
				time: { mode: 'uncontrolled', speed: 1.6, playing: true },
			});
			setInked(true);
		}).catch(() => undefined);
		return () => {
			gone = true;
			engine?.destroy();
			setInked(false);
		};
	}, [text]);
	return (
		<span className="hand-note">
			{!inked && <span>{text}</span>}
			<span className="hand-note-pen" ref={pen} />
		</span>
	);
}
