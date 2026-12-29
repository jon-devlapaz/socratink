import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { feedbackToken } from '../config/feedback-client.ts';
import { OpenSkillMap } from './chat-markdown.tsx';
import { Keep } from './keep-on-map.tsx';
import { PageRoom, RoomCheck } from './turn-view.tsx';
import { ConversationLayout } from './conversation-layout.tsx';
import { Discovery } from './discovery.tsx';
import { HomeNext, type HomeRoom } from './home-next.tsx';
import { FeedbackDialog } from './feedback.tsx';
import { HistoryDialog } from './history.tsx';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { MenuSheet, useSheetGesture } from './menu-sheet.tsx';
import { SettingsDialog } from './settings.tsx';
import { MapAnswer } from './map-ask.tsx';
import { MapRail } from './map-rail.tsx';
import { SkillMapDialog } from './skill-map.tsx';
import { YourMapsDialog } from './your-maps.tsx';
import { JournalDialog } from './journal.tsx';
import { conversationBelongsToUser, namespacedConversationId } from '../config/session.ts';
import { againChatName, returnsToday, type WaitingQuestion } from '../learning/ask-again.ts';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { curatedHomeId } from '../learning/placement-view.ts';
import { dueRooms, endingCheck, loneRoom, mapKnown, railAfterRead, railAfterSend, readyToCheck, type MapListing, type MapView, type OpenGoal, type RailMap } from '../learning/skill-map-view.ts';
import { keepHomeDraft, markRoomStart, seedDueCheck, seedNextRoom, seedRoomPractice, takeSignInSheet } from './client/chat-draft.ts';
import { undoQuestion } from './client/ask-again.ts';
import { askForLibrary, askForLibraryAgain, fetchLibrary, openHomeLibrary, saveCuratedMap, showHomeWithoutLibrary, showPlainHome } from './client/discovery.ts';
import type { MapsAsked } from './client/home-first.ts';
import { useBackSteps } from './client/back-steps.ts';
import { useStillWanted } from './still-wanted.ts';
import { randomId } from './client/random-id.ts';
import { fetchHomeMaps, keepOnMap, fetchSkillMap, readChatMap, linkSkillMap, rememberMapStrip } from './client/skill-map.ts';
import type { mountChatSurface, TranscriptContent } from './chat-surface.tsx';
import type { SessionUser } from './session.ts';
import { conversationSwitchGuidance } from './client/conversation.ts';
import wordmark from './brand-wordmark.png';

type ChatSession = { user: SessionUser;
	/** The learner's maps, when the page read them before the chat opened (home-first.ts). */
	maps?: MapsAsked } & ReturnType<typeof mountChatSurface>;
type DialogPage = 'history' | 'start-over' | 'feedback' | 'map' | 'maps' | 'journal' | 'settings';
/** The map is drawn beside the tutor after a turn ends, so look again a few times: soon, for a quick grade, then
 * later. Drafting took 29s on the hosted preview, and each judge call may run 60s. */
const mapLookAgainMs = [3_000, 8_000, 20_000, 45_000, 90_000];

type ChatPageProps = {
	startChat?: (
		onStartOverDisabledChange: (disabled: boolean) => void,
		onTranscriptChange: (content: TranscriptContent) => void,
	) => Promise<ChatSession | undefined>;
	/** The library, asked for as the page's script started (askForLibrary); Home asks again without it. */
	libraryAnswer?: Promise<LibraryEntry[] | undefined>;
};

/** Home waits this long for the learner's maps before it shows without their next step. */
const mapsWithinMs = 2_000;
type HomeMaps = Awaited<ReturnType<typeof fetchHomeMaps>>;
/** The map list, or nothing when it fails or takes too long. */
const withinTime = (list: Promise<HomeMaps>) => Promise.race([list.catch(() => undefined),
	new Promise<undefined>((done) => setTimeout(() => done(undefined), mapsWithinMs))]);

/** A session that takes longer than this shows the plain Home while it waits. */
const sessionWithinMs = 5_000;

export function ChatPage({ startChat, libraryAnswer }: ChatPageProps = {}) {
	const [content, setContent] = useState<TranscriptContent>({
		history: null,
		active: null,
		questionActive: false,
	});
	const [session, setSession] = useState<ChatSession>();
	const [pullDistance, setPullDistance] = useState(0);
	const [layer, setLayer] = useState<'menu' | DialogPage>();
	const [startOverDisabled, setStartOverDisabled] = useState(true);
	const [startOverDescription, setStartOverDescription] = useState('');
	const [navigationError, setNavigationError] = useState(false);
	const [map, setMap] = useState<'none' | 'shown' | 'off'>('none');
	const hasMap = map === 'shown';
	// The latest read of this conversation's map, for the rail beside the conversation, and what changed since the read before.
	const [railMap, setRailMap] = useState<RailMap>();
	/** This chat works on a goal from the learner's own page that is not on their map: its ending offers to keep it. */
	const [unkept, setUnkept] = useState(false);
	/** Counts the presses of Keep, so a read of the map that began before one never shows what was there then. */
	const [keepPress, setKeepPress] = useState(0);
	// Any answer but 'off' means the server keeps skill maps, so "Your maps" can show.
	const [mapsOn, setMapsOn] = useState(false);
	// A map opened from "Your maps"; otherwise the map page shows this conversation's map.
	const [listedMap, setListedMap] = useState<{ id: string; offeredRoomId?: string; returnRoomId?: string }>();
	/** The journal shows one room when opened from that room on the map. */
	const [journalRoom, setJournalRoom] = useState<string>();
	// A map the learner has not opened yet gets a quiet teal ring on the ink dot, until they open it.
	const [mapSeen, setMapSeen] = useState(true);
	const newMap = hasMap && !mapSeen;
	// The curated maps Home lists; empty while the library is off.
	const [library, setLibrary] = useState<LibraryEntry[]>([]);
	// The learner's maps in use, for Home's next step; empty for a first visit.
	const [myMaps, setMyMaps] = useState<MapListing[]>([]);
	/** The page goal the learner left before its written question, so it has no map: Home's way back to its chat. */
	const [openGoal, setOpenGoal] = useState<OpenGoal>();
	/** The question the learner kept longest ago that is back today. */
	const [waiting, setWaiting] = useState<WaitingQuestion | 'dropped'>();
	// The shelf leaves out the library maps the learner already has, unless none would be left.
	const owned = new Set(myMaps.flatMap((listing) => listing.library ?? []));
	const ownsAll = library.every((entry) => owned.has(entry.id));
	const brand = useRef<HTMLButtonElement>(null);
	const menuTrigger = useRef<HTMLButtonElement>(null);
	/** Which control asked to leave this conversation: the logo goes Home, the menu's New topic starts one. */
	const [leaveFrom, setLeaveFrom] = useState<'home' | 'new-topic'>('new-topic');
	/** Going Home deletes nothing that is known to be there, so its key is not red. */
	const [leavePlain, setLeavePlain] = useState(false);
	/** Counts the logo's taps on a blank Home: each one brings Home back to its first screen. */
	const [homeVisit, setHomeVisit] = useState(0);
	const settingsTrigger = useRef<HTMLButtonElement>(null);
	/** The shelf's "Your maps", while the page it opened is up: focus goes back to it. */
	const shelfLink = useRef<HTMLElement>(null);
	const skipMenuFocus = useRef(false);
	const focusHistoryComposer = useRef(false);
	useEffect(() => {
		let active = true;
		let mounted: ChatSession | undefined;
		// Home never stays hidden for the library (discovery.css) when the session fails or hangs.
		const waited = setTimeout(showPlainHome, sessionWithinMs);
		if (startChat) void startChat(setStartOverDisabled, setContent).then((next) => {
			// Once the session has answered, the library's own limit holds Home (fetchLibrary), not this one.
			clearTimeout(waited);
			if (!next) showPlainHome();
			if (!active) return next?.dispose();
			mounted = next;
			setSession(next);
		}, (error: unknown) => {
			showPlainHome();
			throw error;
		});
		return () => {
			clearTimeout(waited);
			active = false;
			mounted?.dispose();
		};
	}, [startChat]);
	/** Counts the reads of Home's maps, so an older answer never lands over a newer one. */
	const mapsRead = useRef(0);
	/** Puts the learner's maps in use, and what else waits for them, on Home. No answer shows Home without them. */
	const takeHomeMaps = (listed: HomeMaps | undefined) => {
		const inUse = (listed?.maps ?? []).filter((each) => !each.archived);
		if (inUse.length) setMapsOn(true);
		setMyMaps(inUse);
		setOpenGoal(listed?.open);
		setWaiting(listed?.waiting?.find(({ back }) => returnsToday(back, Date.now())));
	};
	/** A map was archived, brought back or renamed over Home: Home reads its maps again before the dialog says so, so it
	 * never offers a check on a map the learner just put away. */
	const rereadHomeMaps = async () => {
		const read = ++mapsRead.current;
		const listed = await withinTime(fetchHomeMaps(session!.conversationId));
		if (read === mapsRead.current) takeHomeMaps(listed);
	};
	useEffect(() => {
		if (!session) return;
		// A conversation begun at a room opens on the room, never on Home.
		if (session.opensOnRoom) {
			const shown = setTimeout(showPlainHome, 2_000);
			return () => clearTimeout(shown);
		}
		// With the library off there is nothing to ask for: Home shows as it is.
		if (!session.user.library) { showHomeWithoutLibrary(); return; }
		let active = true;
		// The next step and the shelf land together, so the shelf never jumps down when the maps arrive. A slow or
		// failed map list shows Home without the next step, never a longer wait. A guest minted just now has no maps.
		const read = ++mapsRead.current;
		const maps = session.user.fresh ? Promise.resolve<HomeMaps>({ maps: [] })
			: withinTime(Promise.resolve(session.maps?.answer).then((known) => known ?? fetchHomeMaps(session.conversationId)));
		const asked = libraryAnswer ?? askForLibrary();
		void Promise.all([fetchLibrary(asked), maps]).then(([found, listed]) => {
			if (!active) return;
			if (read === mapsRead.current) takeHomeMaps(listed);
			setLibrary(found);
		});
		// No answer in time: Home shows without its shelf, and it arrives when a second ask is answered.
		void askForLibraryAgain(asked).then((late) => {
			if (active && late?.length) setLibrary(late);
		});
		return () => { active = false; };
	}, [session, libraryAnswer]);
	// The transcript repaints its settled turns when a turn starts, settles or is restored, not per streamed word.
	// The map keeps changing after it is drawn (each answer is judged beside the tutor), so keep looking.
	const takeMap = (id: string, found: Awaited<ReturnType<typeof fetchSkillMap>>) => {
		if (found !== 'off') setMapsOn(true);
		rememberMapStrip(id, Boolean(found && found !== 'off'));
		if (found && found !== 'off' && map === 'none') setMapSeen(mapKnown(found.id, id, mapWasSeen));
		if (found && found !== 'off') setRailMap((before) => railAfterRead(before, found, content.endedBy));
		if (found) setMap(found === 'off' ? 'off' : 'shown');
	};
	const takeRead = (id: string, { found, unkept: waits }: Awaited<ReturnType<typeof readChatMap>>) => {
		setUnkept(waits);
		takeMap(id, found);
	};
	useEffect(() => {
		if (!session || map === 'off') return;
		let active = true;
		const look = () => readChatMap(session.conversationId).then((read) => { if (active) takeRead(session.conversationId, read); }, () => {});
		void look();
		const again = mapLookAgainMs.map((ms) => setTimeout(look, ms));
		return () => {
			active = false;
			again.forEach(clearTimeout);
		};
	}, [session, content.history, content.endedBy, map, keepPress]);
	/** Keeps this chat's goal on the learner's map, then shows what is stored, not what was pressed. */
	const pressKeep = async () => {
		if (!session) return;
		setKeepPress((count) => count + 1);
		await keepOnMap(session.conversationId).catch(() => undefined); // guard-ok: hidden-failure: the map is read next, and the line under the button says so when it did not change
		const read = await readChatMap(session.conversationId);
		takeRead(session.conversationId, read);
		setKeepPress((count) => count + 1);
		if (read.unkept) throw new Error('The map did not change.');
	};
	// Start over locks once an answer is sent (here, or in another tab and restored here). News belongs to one
	// answer, so the last answer's news leaves the rail until the new answer's grade lands.
	useEffect(() => {
		if (startOverDisabled) setRailMap((before) => railAfterSend(before, content.endedBy));
	}, [startOverDisabled, content.endedBy]);
	const openMenu = () => {
		if (!session) return;
		skipMenuFocus.current = false;
		setLayer('menu');
	};
	const openDialog = (page: DialogPage) => {
		skipMenuFocus.current = true;
		setNavigationError(false);
		setLayer(page);
	};
	// The room the learner is in and when its own check opens, for the line under a room's ending (onboarding, 2026-12-18).
	const ending = session && endingCheck(railMap?.view, session.conversationId, railMap?.graded !== undefined && railMap.graded === content.endedBy);
	const roomCheck = ending && { ...ending, guest: session.user.kind !== 'registered' };
	const openMap = () => {
		setListedMap(undefined);
		setMapSeen(true);
		markMapSeen(railMap?.view.id ?? session?.conversationId);
		openDialog('map');
	};
	// Back from sign-in, the sheet the learner signed in from opens again (phone audit PR 8).
	useEffect(() => {
		if (!session) return;
		// A door returns to the exact map (including a guest alias) and room, once. The fragment
		// keeps the conversation id out of requests for the two HTML pages.
		const { location, history } = window;
		const back = new URLSearchParams(location.hash.slice(1));
		const id = back.get('map');
		const room = back.get('room');
		if (id && room && conversationBelongsToUser(id, session.user.userId, session.user.aliases)) {
			history.replaceState(history.state, '', location.pathname + location.search);
			setListedMap({ id, returnRoomId: room });
			openDialog('map');
			return;
		}
		const sheet = takeSignInSheet();
		if (sheet) openDialog(sheet);
	}, [session]);
	const closeDialog = () => setLayer(undefined);
	/** The page over the conversation. The menu alone is not one: the learner has not gone anywhere yet. */
	const page = layer === 'menu' ? undefined : layer;
	/** Something newer than Home's lines and keys: a page over it, or words just sent from it. A room still opening is
	 * called off, so it never takes the learner out of the conversation they started meanwhile (Astra, PR 724). */
	const awayFromHome = Boolean(page) || (startOverDisabled && Boolean(session?.hasConversation()));
	const { stillWanted } = useStillWanted(page);
	// Browser Back closes the open sheet or dialog instead of leaving Socratink.
	useBackSteps(layer ? 1 : 0, closeDialog);
	/** Every way into another conversation. Words left in Home's composer wait for the next Home: under the blank Home
	 * they were typed on, nothing leads back to them (Astra, PR 632 and PR 724). A chat's own words stay with that chat. */
	const goTo = (conversationId: string) => {
		if (!session) return false;
		const fromHome = !session.hasConversation() && !session.showsRoom();
		if (fromHome) keepHomeDraft(session.user.userId, document.querySelector<HTMLTextAreaElement>('#message')?.value ?? '');
		const switched = session.switchConversation(conversationId);
		// Still on Home: its composer has the words, and a copy would bring them back after the learner deletes them.
		if (!switched && fromHome) keepHomeDraft(session.user.userId, '');
		return switched;
	};
	/** Back to a room's open conversation. On a one-room map (a goal from the learner's page) the one already on screen
	 * only needs the page over it closed: a switch would reload it and reset the learner's other tabs. */
	const goBackTo = (conversationId: string, roomsOnMap: number) => {
		if (!session) return false;
		if (roomsOnMap !== 1 || conversationId !== session.conversationId) return goTo(conversationId);
		closeDialog();
		return true;
	};
	/** Starts a new conversation on a room of the open map, with the learner's opener in the composer. A map with
	 * no answers yet opens on the room itself instead, as "Start with" does on Home, so nothing waits in the
	 * learner's name (the shelf's "Start with" did this before the map page took it over, 2026-12-11). */
	const practice = async (view: MapView, room: MapView['rooms'][number], wanted: () => boolean) => {
		if (!session) return false;
		const next = namespacedConversationId(session.user.userId, randomId());
		const now = Date.now();
		// A due room is a check from memory: always a new conversation. Any other room goes back to the one left open in it.
		const started = await linkSkillMap(next, listedMap?.id ?? session.conversationId, room.id, undefined, !dueRooms(view, now).includes(room)).catch(() => undefined);
		if (!started || !wanted()) return false;
		if (started.resume) return goBackTo(started.resume, view.rooms.length);
		seedRoomPractice(next, view, room, now, started.opening);
		return goTo(next);
	};
	/** Home's line: a check from memory on a room ready to check, in a new conversation, as the map page starts one. */
	const checkRoom = async (room: HomeRoom, wanted: () => boolean) => {
		if (!session) return false;
		const next = namespacedConversationId(session.user.userId, randomId());
		try { await linkSkillMap(next, room.mapId, room.id, undefined, false); } catch { return false; }
		if (!wanted()) return false;
		seedDueCheck(next, room);
		return goTo(next);
	};
	/** Home's Continue: work on the map's next room, as the map page's Practice starts it. The conversation the
	 * learner left open in that room comes back; with none, a new one starts. */
	const continueMap = async (listing: MapListing, wanted: () => boolean) => {
		if (!session || !listing.next) return false;
		const next = namespacedConversationId(session.user.userId, randomId());
		const started = await linkSkillMap(next, listing.id, listing.next.id, undefined, true).catch(() => undefined);
		if (!started || !wanted()) return false;
		if (started.resume) return goBackTo(started.resume, listing.rooms);
		seedNextRoom(next, listing, listing.next, started.opening);
		return goTo(next);
	};
	/** A question the learner kept opens on its card, in the one chat it comes back in. */
	const openAgain = ({ id }: WaitingQuestion) => {
		if (!session) return false;
		const next = namespacedConversationId(session.user.userId, againChatName(id));
		markRoomStart(next, { roomTitle: '', canDo: '' });
		return goTo(next);
	};
	/** The learner lets a question that is back go, as Undo does in its chat. Another that is back waits for the next visit, so a second tap can't take it too. */
	const dropAgain = async ({ conversationId, submissionId }: WaitingQuestion) => {
		await undoQuestion(conversationId, submissionId);
		setWaiting('dropped');
	};
	const openListedMap = (id: string) => {
		setListedMap({ id });
		openDialog('map');
	};
	/** "Start with" a room: the learner's copy of the curated map and a new conversation at that room,
	 * which opens on the room's opening. Nothing is sent in the learner's name. */
	const begin = async (entry: LibraryEntry, room: LibraryEntry['rooms'][number], said: string | undefined, use: string | undefined, wanted: () => boolean) => {
		if (!session) return false;
		const home = curatedHomeId(session.user.userId, entry.id);
		const next = namespacedConversationId(session.user.userId, randomId());
		try {
			await saveCuratedMap(home);
			if (!wanted()) return false;
			await linkSkillMap(next, home, room.id, use, false);
		} catch { return false; }
		if (!wanted()) return false;
		markRoomStart(next, { roomTitle: room.title, canDo: room.canDo, ...(said ? { said } : said === '' ? { skipped: true } : {}) });
		return goTo(next);
	};
	/** The library has one way in, Home's shelf, so placement is always offered (map consolidation PR 6,
	 * 2026-12-11). A new, empty conversation shows Home, on `topicId`'s map when given; the one the learner leaves
	 * stays in History with its unsent words, as Practice leaves it. */
	const toLibrary = (topicId?: string) => {
		if (!session) return false;
		openHomeLibrary(topicId);
		return goTo(namespacedConversationId(session.user.userId, randomId()));
	};
	const restoreFocus = () => menuTrigger.current?.focus();
	/** New topic and the logo both leave this conversation for a new, empty one: Home. The conversation stays in
	 * History. New topic asks first whenever something would close; the logo asks only when unsent work would be
	 * lost (Jon 2026-12-13). On a blank Home there is nothing to leave. */
	const leaveConversation = (from: 'home' | 'new-topic') => {
		if (!session) return;
		setLeaveFrom(from);
		const description = session.startOverDescription(from === 'home');
		setLeavePlain(from === 'home' && !session.leaveDeletesWork());
		// Nothing would be lost. On a room, or after past turns when the logo goes Home, it goes at once;
		// on a blank Home there is nothing to start over.
		if (!description) {
			const leaves = session.showsRoom() || (from === 'home' && session.hasConversation());
			if (leaves && !session.startOver()) {
				setStartOverDescription('');
				setNavigationError(true);
				openDialog('start-over');
			}
			return;
		}
		setStartOverDescription(description);
		openDialog('start-over');
	};
	/** The logo goes Home (Jon 2026-12-13). While the tutor replies, as New topic does, it waits. On Home itself
	 * (a library map or its placement included) it goes back to the first screen; a draft in the composer stays. */
	const goHome = () => {
		if (!session || startOverDisabled) return;
		if (!session.hasConversation() && !session.showsRoom()) { setHomeVisit((visit) => visit + 1); return; }
		leaveConversation('home');
	};
	const peekGesture = useSheetGesture('open', openMenu, setPullDistance);
	const menuButton = {
		type: 'button',
		'aria-expanded': layer === 'menu',
		'aria-haspopup': 'dialog',
		'aria-controls': 'menu-dialog',
		disabled: !session,
	} as const;

	return (
		<>
			<Button asChild variant="link">
				<a className="skip-link" href="#main-content">
					Skip to main content
				</a>
			</Button>
			<div
				{...(session ? peekGesture : {})}
				className="peek-handle"
				id="peek-handle"
				aria-hidden="true"
			/>
			<div className="app-canvas">
				<header className="app-header">
					<div className="app-header-row">
						<Button
							ref={brand}
							variant="ghost"
							className="brand-lockup"
							id="home-trigger"
							type="button"
							disabled={!session}
							onClick={goHome}
						>
							<span className="brand-mark" aria-hidden="true" />
							<img className="brand-name" src={wordmark} alt="" />
							<span className="sr-only">Home</span>
						</Button>
						<Button
							{...menuButton}
							ref={menuTrigger}
							variant="ghost"
							className="menu-trigger"
							id="menu-trigger"
							aria-label={newMap && !(railMap && loneRoom(railMap.view)) ? 'Open menu. Your map is ready.' : 'Open menu'}
							data-new-map={newMap || undefined}
							onClick={openMenu}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M4 7h16M4 12h16M4 17h16" />
							</svg>
						</Button>
						<Button
							ref={settingsTrigger}
							variant="ghost"
							className="settings-trigger"
							id="settings-trigger"
							type="button"
							aria-label="Settings"
							aria-haspopup="dialog"
							aria-expanded={layer === 'settings'}
							disabled={!session}
							onClick={() => openDialog('settings')}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
								<circle cx="15" cy="7" r="2" />
								<circle cx="9" cy="17" r="2" />
							</svg>
						</Button>
					</div>
					{railMap && <MapRail map={railMap.view} news={railMap.news} ready={newMap} onOpen={openMap} />}
				</header>
				<OpenSkillMap.Provider value={hasMap ? openMap : map === 'none' && mapsOn ? 'none' : 'off'}>
					<RoomCheck.Provider value={roomCheck}>
					<PageRoom.Provider value={unkept || Boolean(railMap && loneRoom(railMap.view))}>
					<Keep.Provider value={unkept ? pressKeep : undefined}>
					<ConversationLayout {...content}
						mapAnswer={content.mapAsks && session ? <MapAnswer key={content.mapAsks} conversationId={session.conversationId} hasMap={hasMap} onRead={(found) => takeMap(session.conversationId, found)} onOpen={openMap} /> : undefined}
						discovery={session && library.length > 0 ? <Discovery key={homeVisit} library={library} owned={ownsAll ? undefined : owned} userId={session.user.userId} onBegin={begin} away={awayFromHome}
							onOpenMap={session.user.kind === 'registered' ? openListedMap : undefined}
							next={myMaps.length > 0 || openGoal || waiting ? <HomeNext away={awayFromHome} maps={myMaps} open={openGoal} waiting={waiting} onAgain={openAgain} onDrop={dropAgain} onOpenGoal={goTo} now={Date.now()} onCheck={checkRoom} onContinue={continueMap} /> : undefined}
							maps={myMaps.length > 0 ? { ready: readyToCheck(myMaps).length, onOpen: (link) => { shelfLink.current = link; openDialog('maps'); } } : undefined} /> : undefined} />
					</Keep.Provider>
					</PageRoom.Provider>
					</RoomCheck.Provider>
				</OpenSkillMap.Provider>
			</div>
			<MenuSheet
				open={layer === 'menu'}
				pullDistance={pullDistance}
				onClose={() => setLayer(undefined)}
				onCloseFocus={() => {
					if (!skipMenuFocus.current) restoreFocus();
				}}
				startOverDisabled={startOverDisabled}
				onStartOver={() => leaveConversation('new-topic')}
				onHistory={() => openDialog('history')}
				onMap={hasMap ? openMap : undefined}
				newMap={newMap}
				onMaps={mapsOn ? () => openDialog('maps') : undefined}
				onJournal={hasMap ? () => { setJournalRoom(undefined); openDialog('journal'); } : undefined}
				onFeedback={feedbackToken ? () => openDialog('feedback') : undefined}
				gauntletHref={mapsOn ? '/gauntlet?topic=opportunity-cost' : undefined}
			/>
			<SettingsDialog
				open={layer === 'settings'}
				registered={session?.user.kind === 'registered'}
				tutorModels={session?.user.tutorModels}
				sound={session?.sound}
				onForget={session?.user.kind === 'guest' ? session.forgetGuest : undefined}
				onClose={closeDialog}
				onCloseFocus={() => settingsTrigger.current?.focus()}
			/>
			{session && (
				<HistoryDialog
					open={layer === 'history'}
					currentId={session.conversationId}
					registered={session.user.kind === 'registered'}
					onStart={() => {
						focusHistoryComposer.current = true;
						closeDialog();
					}}
					navigationError={navigationError ? conversationSwitchGuidance : undefined}
					onSelect={(id) => {
						if (!goTo(id)) setNavigationError(true);
					}}
					onClose={closeDialog}
					onCloseFocus={() => {
						if (focusHistoryComposer.current) session.focusComposer();
						else restoreFocus();
						focusHistoryComposer.current = false;
					}}
				/>
			)}
			<Dialog
				open={layer === 'start-over'}
				onOpenChange={(value) => {
					if (!value) closeDialog();
				}}
			>
				<DialogContent
					id="start-over-dialog"
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						if (leaveFrom === 'home') brand.current?.focus();
						else restoreFocus();
					}}
				>
					<div className="start-over-content">
						<DialogTitle>{leaveFrom === 'home' ? 'Go to Home?' : 'Start a new topic?'}</DialogTitle>
						<DialogDescription>
							{startOverDescription}{' '}
							{leaveFrom === 'new-topic' ? 'Saved conversations are in History.'
								: session?.hasReply() && 'Everything you sent is saved. You can open it again from History.'}
						</DialogDescription>
						{navigationError && <p role="alert">{conversationSwitchGuidance}</p>}
						<div className="start-over-actions">
							<Button variant="secondary" onClick={closeDialog}>
								Keep this conversation
							</Button>
							<Button variant="secondary" id="start-over-confirm" data-plain={leavePlain || undefined} onClick={() => {
								if (!session?.startOver()) setNavigationError(true);
							}}>
								{leaveFrom === 'home' ? 'Go to Home' : 'Start new topic'}
							</Button>
						</div>
					</div>
				</DialogContent>
			</Dialog>
			{session && mapsOn && (
				<YourMapsDialog
					open={layer === 'maps'}
					onChanged={rereadHomeMaps}
					onLibrary={toLibrary}
					onClose={closeDialog}
					onCloseFocus={() => {
						if (layer !== 'map') (shelfLink.current ?? menuTrigger.current)?.focus();
						shelfLink.current = null;
					}}
					onSelect={(id, offeredRoomId) => {
						setListedMap({ id, offeredRoomId });
						setLayer('map');
					}}
				/>
			)}
			{session && (hasMap || listedMap) && (
				<SkillMapDialog
					open={layer === 'map'}
					onChanged={rereadHomeMaps}
					offeredRoomId={listedMap?.offeredRoomId} returnRoomId={listedMap?.returnRoomId}
					conversationId={listedMap?.id ?? session.conversationId}
					// The rail's map is this conversation's; a map opened from the list reads its own, as itself.
					known={listedMap ? undefined : railMap?.view}
					whole={Boolean(listedMap)}
					onClose={closeDialog}
					onCloseFocus={() => {
						if (layer !== 'journal') setListedMap(undefined);
						if (layer !== 'maps' && layer !== 'journal') restoreFocus();
					}}
					onMaps={mapsOn ? () => openDialog('maps') : undefined}
					onSwitch={mapsOn ? (id) => setListedMap({ id }) : undefined}
					// Home fetches the library itself, so the switcher needs only the flag: a room conversation never fetches it.
					onLibrary={session.user.library ? () => toLibrary() : undefined}
					onPractice={(view, room, wanted) => {
						const here = stillWanted();
						return practice(view, room, () => here() && wanted());
					}}
					onWords={(roomId) => {
						setJournalRoom(roomId);
						setLayer('journal');
					}}
				/>
			)}
			{session && (hasMap || listedMap) && (
				<JournalDialog
					open={layer === 'journal'}
					conversationId={listedMap?.id ?? session.conversationId}
					roomId={journalRoom}
					onAllRooms={() => setJournalRoom(undefined)}
					onClose={closeDialog}
					onCloseFocus={() => {
						setListedMap(undefined);
						setJournalRoom(undefined);
						restoreFocus();
					}}
					onPractice={async (roomId, latest) => {
						const here = stillWanted();
						const wanted = () => here() && latest();
						const view = await fetchSkillMap(listedMap?.id ?? session.conversationId).catch(() => undefined);
						const room = view && view !== 'off' ? view.rooms.find((each) => each.id === roomId) : undefined;
						return view && view !== 'off' && room && wanted() ? practice(view, room, wanted) : false;
					}}
				/>
			)}
			{feedbackToken && session && (
				<FeedbackDialog
					open={layer === 'feedback'}
					token={feedbackToken}
					registered={session.user.kind === 'registered'}
					onClose={closeDialog}
					onCloseFocus={restoreFocus}
				/>
			)}
		</>
	);
}

/** Kept by the map's own id, so "Your map is ready" shows once for a map, not again in each new room or check on
 * it (learner audit, 2026-12-14). A mark from before that, kept by conversation, still counts. */
const mapSeenKey = (mapId: string) => `socratink-map-seen:${mapId}`;

function mapWasSeen(mapId: string | undefined): boolean {
	if (!mapId) return false;
	try { return localStorage.getItem(mapSeenKey(mapId)) === '1'; } catch { return true; }
}

function markMapSeen(mapId: string | undefined) {
	if (!mapId) return;
	try { localStorage.setItem(mapSeenKey(mapId), '1'); } catch {}
}
