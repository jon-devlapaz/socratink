import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { ConversationSummary } from '../config/conversations.ts';
import { keepDraftsForSignIn } from './client/chat-draft.ts';
import { fetchConversations } from './client/conversation-list.ts';
import { DrawerGrab } from './drawer.tsx';

const legacyHistoryKeyPrefix = 'socratink-chat-history';
type HistoryState = { kind: 'loading' | 'error' } | { kind: 'loaded'; entries: ConversationSummary[] };

type HistoryProps = {
	open: boolean;
	navigationError?: string;
	currentId: string;
	registered: boolean;
	onStart: () => void;
	onClose: () => void;
	onCloseFocus: () => void;
	onSelect: (id: string) => void;
};

/** History is a drawer over the conversation, like Settings (Jon, 2027-01-01: he picked "Sheet" from three prototypes of
 * Emil Kowalski's prototype skill): the learner stays where they were, and its rows are grouped by day. */
export function HistoryDialog({
	open, currentId, registered, onStart, onClose, onCloseFocus, onSelect, navigationError,
}: HistoryProps) {
	return (
		<Dialog
			open={open}
			onOpenChange={(value) => {
				if (!value) onClose();
			}}
		>
			<DialogContent
				id="history-dialog"
				className="drawer-dialog"
				aria-describedby="history-summary history-empty"
				onOpenAutoFocus={(event) => {
					// Start on Done, not the grab bar, as Settings does.
					event.preventDefault();
					document.querySelector<HTMLElement>('#history-close')?.focus();
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					onCloseFocus();
				}}
			>
				<DrawerGrab label="Close History" onClose={onClose} />
				{navigationError && <p role="alert">{navigationError}</p>}
				<HistoryList
					currentId={currentId}
					registered={registered}
					onStart={onStart}
					onSelect={(id) => (id === currentId ? onClose() : onSelect(id))}
					onClose={onClose}
				/>
			</DialogContent>
		</Dialog>
	);
}

function HistoryList({
	registered,
	onStart,
	currentId,
	onSelect,
	onClose,
}: Pick<HistoryProps, 'currentId' | 'registered' | 'onStart' | 'onSelect' | 'onClose'>) {
	const [state, setState] = useState<HistoryState>({ kind: 'loading' });
	const [attempt, setAttempt] = useState(0);
	const retry = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let current = true;
		void fetchConversations().then(
			(entries) => {
				if (current) setState({ kind: 'loaded', entries });
			},
			() => {
				if (current) setState({ kind: 'error' });
			},
		);
		return () => {
			current = false;
		};
	}, [attempt]);
	useEffect(() => {
		if (state.kind === 'error') retry.current?.focus();
	}, [state]);
	const empty = state.kind === 'loaded' && state.entries.length === 0;
	return (
		<div className="history-page">
			<div className="sheet-head">
				<DialogTitle>{empty ? 'No conversations yet' : 'History'}</DialogTitle>
				<Button id="history-close" type="button" variant="secondary" onClick={onClose}>
					Done
				</Button>
			</div>
			<DialogDescription id={empty ? 'history-empty' : 'history-summary'} className="history-note">
				{empty
					? 'Your conversations appear here after you send a message.'
					: 'Your conversations. Choose one to open it.'}
			</DialogDescription>
			{state.kind === 'loading' && (
				<p id="history-status" role="status">
					Loading your conversations…
				</p>
			)}
			{state.kind === 'error' && (
				<>
					<p id="history-status" role="status">
						History could not load. Check your connection and try again.
					</p>
					<Button
						ref={retry}
						id="history-retry"
						type="button"
						variant="secondary"
						onClick={() => {
							setState({ kind: 'loading' });
							setAttempt((value) => value + 1);
						}}
					>
						Try again
					</Button>
				</>
			)}
			{state.kind === 'loaded' &&
				(state.entries.length > 0 ? (
					<div id="history-list">
						{historyGroups(state.entries).map((group) => (
							<section key={group.label} aria-labelledby={`history-${group.label.toLowerCase()}`}>
								<h3 id={`history-${group.label.toLowerCase()}`}>{group.label}</h3>
								<ol>
									{group.entries.map((entry) => (
										<li key={entry.id}>
											<Button
												variant="ghost"
												aria-current={entry.id === currentId || undefined}
												onClick={() => onSelect(entry.id)}
											>
												<span className="history-title">{entry.title}</span>
												{entry.id === currentId ? (
													<span className="history-when">Open now</span>
												) : (
													<time className="history-when" dateTime={entry.updatedAt}>
														{usedLabel(entry.updatedAt)}
													</time>
												)}
											</Button>
										</li>
									))}
								</ol>
							</section>
						))}
					</div>
				) : (
					<>
						<Button id="history-start" type="button" onClick={onStart}>
							Start a conversation
						</Button>
						{!registered && (
							<p id="history-guest" className="history-note">
								<Button asChild variant="link"><a href="/login.html" onClick={() => keepDraftsForSignIn('history')}>Sign in</a></Button> to keep your History across devices.
							</p>
						)}
					</>
				))}
		</div>
	);
}

export function forgetLegacyHistory() {
	try {
		for (const key of Object.keys(localStorage))
			if (key.startsWith(legacyHistoryKeyPrefix)) localStorage.removeItem(key);
	} catch {}
}

type HistoryGroup = { label: 'Today' | 'Yesterday' | 'Earlier'; entries: ConversationSummary[] };

/** The rows under Today, Yesterday and Earlier by the learner's own calendar day, in the server's order (newest first).
 * A group with no rows is left out. */
export function historyGroups(entries: readonly ConversationSummary[], now = new Date()): HistoryGroup[] {
	const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString();
	const today: ConversationSummary[] = [];
	const before: ConversationSummary[] = [];
	const earlier: ConversationSummary[] = [];
	for (const entry of entries) {
		const day = new Date(entry.updatedAt).toDateString();
		(day === now.toDateString() ? today : day === yesterday ? before : earlier).push(entry);
	}
	const groups: HistoryGroup[] = [{ label: 'Today', entries: today }, { label: 'Yesterday', entries: before }, { label: 'Earlier', entries: earlier }];
	return groups.filter((group) => group.entries.length > 0);
}

export function usedLabel(usedAt: string, now = new Date()): string {
	const used = new Date(usedAt);
	if (used.toDateString() === now.toDateString()) {
		return used.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	}
	return used.toLocaleDateString(undefined, {
		month: 'short',
		day: 'numeric',
		...(used.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
	});
}
