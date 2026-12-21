import { useRef, useState, type ReactNode } from 'react';
import { AnimatedShinyText } from '@/components/magicui/animated-shiny-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Bookmark } from 'lucide-react';

import type { TranscriptContent } from './chat-surface.tsx';
import { HomeDrawer } from './home-drawer.tsx';
import { Tray, TrayKey } from './tray.tsx';
import { Intro, IntroStarters, withStarter } from './intro.tsx';

/** Begin's "Try an example" (discovery.tsx): things a learner might bring, one per press. */
const examples = [
	'I’m studying neuroscience this semester.',
	'I have an exam on Friday and I’m struggling with recursion.',
	'I’m halfway through Thinking, Fast and Slow.',
	'Why does losing £100 feel worse than gaining £100 feels good?',
	'I want to understand inflation.',
	'I’ve always wanted to understand Nietzsche.',
];

/** `discovery` is Home's library (discovery.tsx), present only when curated maps are on. */
export function ConversationLayout({ history, active, questionActive, discovery }: TranscriptContent & { discovery?: ReactNode }) {
	const message = useRef<HTMLTextAreaElement>(null);
	const example = useRef(-1);
	/** The learner's own words are in the box: an example never writes over them, so its key steps away. */
	const [own, setOwn] = useState(false);
	/** The example the key itself put in the box: anything else there, even an example's own words typed by hand, is the learner's. */
	const inserted = useRef('');
	const isOwn = (text: string) => text.trim() !== '' && text !== inserted.current;

	function tryExample() {
		const input = message.current;
		if (!input || input.disabled) return;
		// A draft put back on load sends no input event: found here, it keeps its place and the key steps away.
		if (isOwn(input.value)) { setOwn(true); input.focus(); return; }
		example.current = (example.current + 1) % examples.length;
		inserted.current = examples[example.current]!;
		input.setRangeText(inserted.current, 0, input.value.length, 'end');
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.focus();
	}

	function startDraft(starter: string) {
		const input = message.current;
		if (!input || input.disabled) return;
		input.setRangeText(withStarter(input.value, starter), 0, input.value.length, 'end');
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.focus();
	}

	return (
		<div className="conversation-layout">
			<main id="main-content" className="stage" tabIndex={-1}>
				<Intro />
				{discovery}
				<Card
					role="region"
					className="active-node gap-0 rounded-none border-0 bg-transparent py-0 shadow-none"
					aria-label="Current step"
				>
					<h1 className="sr-only">Your conversation</h1>
					<Button
						size="sm"
						variant="ghost"
						className="trail-toggle"
						id="trail-toggle"
						type="button"
						hidden
						aria-expanded="false"
						aria-controls="messages"
					>
						<Bookmark className="trail-mark" aria-hidden="true" />
						<span id="trail-toggle-label">
							Earlier steps
						</span>
					</Button>
					<div className="active-scroll">
						<ol id="messages" hidden aria-label="Earlier steps">
							{history}
						</ol>
						<div id="active-turn">{active}</div>
					</div>
					{questionActive && <div className="question-overflow-cue" aria-hidden="true" />}
					<Button
						size="sm"
						variant="outline"
						className="jump-latest"
						id="jump-latest"
						type="button"
						hidden
						aria-label="Jump to latest"
					>
						<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M3.5 6.25 8 10.75l4.5-4.5"
								stroke="currentColor"
								strokeWidth="1.5"
								strokeLinecap="round"
								strokeLinejoin="round"
							/>
						</svg>
						Latest
					</Button>
				</Card>
			</main>

			<footer className="dock">
				<div className="composer-shell">
					{discovery && <HomeDrawer />}
					<p id="storage-notice" role="status" />
					<p id="guest-turns-notice" role="status" />
					<p id="composer-over" role="status" hidden />
					<form
						id="chat"
						inert={questionActive}
						onPointerDown={(event) => {
							const input = message.current;
							if (!input || input.disabled || questionActive || event.button !== 0) return;
							if (!(event.target instanceof Element) || event.target.closest('button, textarea, label')) return;
							event.preventDefault();
							input.focus();
						}}
					>
						<Label className="sr-only" htmlFor="message">
							Message Socratink
						</Label>
						<Textarea
							ref={message}
							id="message"
							autoComplete="off"
							name="message"
							placeholder="e.g. recursion, or why tides happen"
							disabled
							rows={2}
							onInput={discovery ? (event) => {
								// Any change by the learner ends the example's claim: only presses back to back on its own words cycle it.
								if (event.currentTarget.value !== inserted.current) inserted.current = '';
								setOwn(isOwn(event.currentTarget.value));
							} : undefined}
						/>
						<div className="composer-footer">
							{/* Shown only on Begin (begin.css). */}
							{discovery && !own && (
								<Button variant="ghost" className="begin-example" type="button" onClick={tryExample}>
									<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
									Try an example
								</Button>
							)}
							<div
								id="dictation-status"
								className="dictation-status"
								role="status"
								aria-live="polite"
								data-state="idle"
							>
								<span className="dictation-voice" aria-hidden="true">
									<span className="dictation-pulse"></span>
									<span className="dictation-bars">
										{Array.from({ length: 14 }, (_, index) => (
											<span key={index} />
										))}
									</span>
									<span className="dictation-timer">0:00</span>
									<span className="dictation-cue">Say “Send message” to send</span>
									<AnimatedShinyText className="dictation-settling">Transcribing</AnimatedShinyText>
								</span>
								<span className="dictation-error" aria-hidden="true" hidden></span>
								<span className="dictation-announcement sr-only"></span>
							</div>
							<div className="composer-send">
								{discovery && <TrayKey />}
								<span className="composer-hint">⌘ / Ctrl + Enter to send</span>
								<Button
									id="dictation-toggle"
									size="icon"
									variant="ghost"
									className="dictation-toggle"
									type="button"
									hidden
									disabled
									aria-pressed="false"
									aria-label="Start dictation"
									aria-describedby="dictation-hint"
								>
									<span className="dictation-icon is-mic" aria-hidden="true">
										<svg viewBox="0 0 24 24" fill="none">
											<rect
												x="9"
												y="3"
												width="6"
												height="11"
												rx="3"
												stroke="currentColor"
												strokeWidth="1.5"
											/>
											<path
												d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v4M9 21h6"
												stroke="currentColor"
												strokeWidth="1.5"
												strokeLinecap="round"
											/>
										</svg>
									</span>
									<span className="dictation-icon is-stop" aria-hidden="true">
										<svg viewBox="0 0 24 24" fill="currentColor">
											<rect x="8" y="8" width="8" height="8" rx="1" />
										</svg>
									</span>
								</Button>
								<Button size="icon" aria-label="Send message" type="submit" disabled>
									<span aria-hidden="true">↑</span>
								</Button>
							</div>
						</div>
						<p id="dictation-hint" className="sr-only">
							Say “Send message” at the end to send it.
						</p>
					</form>
					<IntroStarters onSelect={startDraft} />
					{/* Begin's library shelf stands under the composer (discovery.tsx draws it here). */}
					{discovery && <div id="home-shelf" />}
				</div>
			</footer>
			{discovery && <Tray />}
		</div>
	);
}
