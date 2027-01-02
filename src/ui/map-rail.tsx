import { useEffect, useState } from 'react';
import { checkIsTomorrow, dueRooms, firstToday, loneRoom, mapTitle, roomCount, type MapNews, type MapView } from '../learning/skill-map-view.ts';
import { layoutMap } from './skill-map-layout.ts';

/** `ready` marks a map the learner has not opened yet. On the strip, room news takes the line back. A one-room map is
 * only named: one room is not a map to announce. */
type MapRailProps = { map: MapView; news?: MapNews; ready?: boolean; onOpen: (event: { currentTarget: EventTarget | null }) => void };

const readyWords = 'Your map is ready';

/** The learner's map kept in view beside the conversation, so the chat reads as a step on a path,
 * not a chat log (2026-12-03 "looks like ChatGPT" review). Wide screens get a rail in the left
 * margin; narrower ones a strip under the header. Each is one button that opens the full map.
 * The check count belongs to this map, not the whole shelf. */
export function MapRail({ map, news, ready, onOpen }: MapRailProps) {
	// Chat keeps the same news object until another answer lands. On return, refresh the clock
	// even if the map has not changed, and let a due check take the strip back from old news.
	const [lastReturn, setLastReturn] = useState<{ news?: MapNews }>();
	useEffect(() => {
		const refresh = () => {
			if (document.visibilityState === 'visible') setLastReturn({ news });
		};
		document.addEventListener('visibilitychange', refresh);
		return () => document.removeEventListener('visibilitychange', refresh);
	}, [news]);
	const due = dueRooms(map, Date.now()).length;
	const cue = due ? `${roomCount(due)} ready to check` : undefined;
	const lone = Boolean(loneRoom(map));
	const announced = ready && !lone;
	const notice = cue ?? (announced ? readyWords : undefined);
	const byId = new Map(map.rooms.map((room) => [room.id, room]));
	const rooms = layoutMap(map).rooms.map((place) => byId.get(place.id)!);
	const here = map.rooms.find((room) => room.here);
	const newsRoom = news ? byId.get(news.roomId) : undefined;
	const event = Boolean(news?.event && newsRoom && checkIsTomorrow(newsRoom, Date.now()));
	const newsText = event ? firstToday : news?.text;
	// The strip names the room in work. News from another room (the grader filed an answer there) stays
	// on the rail and the map page, so the one line never reads as "you are in the last room".
	const stripRoom = here ?? newsRoom;
	const stripNews = newsRoom && newsRoom === stripRoom && (!cue || news !== lastReturn?.news) ? news : undefined;
	const spoken = `${announced ? `${readyWords}. ` : ''}Open your full map.${cue ? ` ${cue}.` : ''}`
		+ `${map.clearedCount === 0 ? '' : ` ${map.clearedCount} of ${map.rooms.length} rooms cleared.`}`
		+ `${here?.title ? ` You are in ${here.title}.` : ''}${newsRoom?.title ? ` ${newsRoom.title}: ${newsText!.replace(/\.$/u, '')}.` : ''}`;
	return (
		<>
			<button type="button" className="map-rail" data-lone={lone || undefined} onClick={onOpen} aria-label={spoken}>
				{!lone && <span className="map-rail-title" aria-hidden="true">{mapTitle(map)}</span>}
				{notice && <span className="map-rail-ready" data-due={cue ? true : undefined} aria-hidden="true">{notice}</span>}
				<span className="map-rail-rooms" aria-hidden="true">
					{rooms.map((room) => (
						<span key={room.id} className="map-rail-room" data-room={room.state} data-here={room.here || undefined}
							data-goal={room.goal || undefined} data-checked={(room.visited && room.state !== 'cleared') || undefined}>
							<span className="skill-map-node">{room.helped && <span className="skill-map-help" />}</span>
							{/* The goal is the title above, and an unexplored room has no name yet: marks only. */}
							{!room.goal && room.title && (
								<span className="map-rail-name">
									{room.title}
									{news?.roomId === room.id && <span key={newsText} className="map-rail-news">{newsText}</span>}
								</span>
							)}
						</span>
					))}
				</span>
			</button>
			<button type="button" className="map-strip" onClick={onOpen} aria-label={spoken}>
				<span className="map-strip-text" data-event={(event && Boolean(stripNews)) || undefined} aria-hidden="true">
					{notice && !stripNews ? <span className="map-strip-ready" data-due={cue ? true : undefined}>{notice}</span>
						: <span className="map-strip-room">{stripRoom?.title ?? mapTitle(map)}</span>}
					{stripNews && <span key={newsText} className="map-strip-news">{newsText!.replace(/^Last answer: /u, '')}</span>}
				</span>
				<span className="map-strip-pips" aria-hidden="true">
					{[...rooms].reverse().map((room) => (
						<span key={room.id} data-room={room.state} data-here={room.here || undefined} data-goal={room.goal || undefined}
							data-checked={(room.visited && room.state !== 'cleared') || undefined} />
					))}
				</span>
				<span className="map-strip-more" aria-hidden="true">›</span>
			</button>
		</>
	);
}
