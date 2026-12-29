import { hydrateRoot } from 'react-dom/client';
import { ChatPage } from './chat-page.tsx';
import { tray } from './client/tray.ts';
import { pageGoals } from './client/page-goals.ts';
import { watchTrayOwner } from './client/tray-owner.ts';
import { readOrCreateSession } from './session.ts';
import { homeFirst } from './client/home-first.ts';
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
import './discovery-map.css';
import './begin.css';
import './tray.css';
import './hand.css';
import './home-next.css';
import './ask-again.css';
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
const decideHome = homeFirst();

async function startChat(
	onStartOverDisabledChange: (disabled: boolean) => void,
	onTranscriptChange: (content: TranscriptContent) => void,
) {
	const user = await sessionAnswer;
	if (!user) {
		location.replace('/login.html');
		return;
	}
	const maps = await decideHome(user);
	tray.openFor(user.userId, user.aliases);
	watchTrayOwner(user.userId);
	offerTutorPick(user.tutorModels);
	pageGoals.watch(user.userId);
	forgetLegacyHistory();
	// Show Home before the composer turns on, so focus never lands on a hidden field.
	if (user.library !== true) showHomeWithoutLibrary();
	const controls = mountChatSurface({
		userId: user.userId,
		aliases: user.aliases,
		library: user.library === true,
		onStartOverDisabledChange,
		onTranscriptChange,
	});
	return { user, maps, ...controls };
}

unlockTutorPickFromUrl(location.search);
watchSystemAppearance();
hydrateRoot(requireElement('#root'), <ChatPage startChat={startChat} libraryAnswer={libraryAnswer} />);
