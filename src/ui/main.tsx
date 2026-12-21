import { hydrateRoot } from 'react-dom/client';
import { ChatPage } from './chat-page.tsx';
import { tray } from './client/tray.ts';
import { readOrCreateSession, readSession } from './session.ts';
import { askForLibrary, showHomeWithoutLibrary } from './client/discovery.ts';
import { mountChatSurface, type TranscriptContent } from './chat-surface.tsx';
import { forgetLegacyHistory } from './history.tsx';
import { watchSystemAppearance } from './theme.ts';
import { offerTutorPick, unlockTutorPickFromUrl } from './tutor-pick.ts';
import { requireElement } from './dom.ts';
import './styles.css';
import './menu.css';
import './settings.css';
import './history.css';
import './your-maps.css';
import './skill-map.css';
import './map-switcher.css';
import './skill-map-rooms.css';
import './paper-sheet.css';
import './journal.css';
import './map-rail.css';
import './discovery.css';
import './discovery-cards.css';
import './begin.css';
import './tray.css';
import './home-desk.css';
import './feedback.css';
import './transcript.css';
import './reveal-mark.css';
import './ink-marks.css';
import './chat-markdown.css';
import './questionnaire.css';
import './tool-card.css';
import './dictation.css';
import './buttons.css';

// The page asks for the session and the library as its script starts, not once React has hydrated and the session
// has answered: on a slow phone those were round trips in a row (slow-4G audit, 2026-12-14).
const sessionAnswer = readOrCreateSession();
const libraryAnswer = askForLibrary();

async function startChat(
	onStartOverDisabledChange: (disabled: boolean) => void,
	onTranscriptChange: (content: TranscriptContent) => void,
) {
	const user = await sessionAnswer;
	if (!user) {
		location.replace('/login.html');
		return;
	}
	tray.openFor(user.userId, user.aliases);
	watchTrayOwner(user.userId);
	forgetLegacyHistory();
	offerTutorPick(user.tutorModels);
	// Show Home before the composer turns on, so focus never lands on a hidden field.
	if (user.library !== true) showHomeWithoutLibrary();
	const controls = mountChatSurface({
		userId: user.userId,
		aliases: user.aliases,
		library: user.library === true,
		onStartOverDisabledChange,
		onTranscriptChange,
	});
	return { user, ...controls };
}

/** Someone else signed in from another tab: what the last learner brought must not wait here for them, nor their words
 * be kept as the last learner's, so the page starts again as theirs. A slow answer covers the tray until it comes; a
 * quick one never shows. A read that fails says nothing about who is here. */
function watchTrayOwner(userId: string) {
	let latest = 0;
	const check = async () => {
		const mine = ++latest;
		const slow = setTimeout(() => tray.cover(true), 150);
		const now = await readSession();
		clearTimeout(slow);
		if (now === undefined || now?.userId === userId || now?.aliases.includes(userId)) {
			if (mine === latest) tray.cover(false);
			return;
		}
		tray.leave();
		location.reload();
	};
	window.addEventListener('focus', () => void check());
	window.addEventListener('pageshow', (event) => { if (event.persisted) void check(); });
}

unlockTutorPickFromUrl(location.search);
watchSystemAppearance();
hydrateRoot(requireElement('#root'), <ChatPage startChat={startChat} libraryAnswer={libraryAnswer} />);
