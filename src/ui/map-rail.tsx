import { mapTitle, type MapNews, type MapView } from '../learning/skill-map-view.ts';
import { layoutMap } from './skill-map-layout.ts';

/** `ready` marks a map the learner has not opened yet. On the strip, room news takes the line back. */
type MapRailProps = { map: MapView; news?: MapNews; ready?: boolean; onOpen: () => void };

const readyWords = 'Your map is ready';

/** The learner's map kept in view beside the conversation, so the chat reads as a step on a path,
 * not a chat log (2026-12-03 "looks like ChatGPT" review). Wide screens get a rail in the left
 * margin; narrower ones a strip under the header. Each is one button that opens the full map.
 * Words are few on purpose: marks carry state, and only named rooms and the latest change are text. */
export function MapRail({ map, news, ready, onOpen }: MapRailProps) {
	const byId = new Map(map.rooms.map((room) => [room.id, room]));
	const rooms = layoutMap(map).rooms.map((place) => byId.get(place.id)!);
	const here = map.rooms.find((room) => room.here);
	const newsRoom = news ? byId.get(news.roomId) : undefined;
	// The strip names the room in work. News from another room (the grader filed an answer there) stays
	// on the rail and the map page, so the one line never reads as "you are in the last room".
	const stripRoom = here ?? newsRoom;
	const stripNews = newsRoom && newsRoom === stripRoom ? news : undefined;
	const spoken = `${ready ? `${readyWords}. ` : ''}Open your full map.${map.clearedCount === 0 ? '' : ` ${map.clearedCount} of ${map.rooms.length} rooms cleared.`}`
		+ `${here?.title ? ` You are in ${here.title}.` : ''}${newsRoom?.title ? ` ${newsRoom.title}: ${news!.text}.` : ''}`;
	return (
		<>
			<button type="button" className="map-rail" onClick={onOpen} aria-label={spoken}>
				<span className="map-rail-title" aria-hidden="true">{mapTitle(map)}</span>
				{ready && <span className="map-rail-ready" aria-hidden="true">{readyWords}</span>}
				<span className="map-rail-rooms" aria-hidden="true">
					{rooms.map((room) => (
						<span key={room.id} className="map-rail-room" data-room={room.state} data-here={room.here || undefined}
							data-checked={(room.visited && room.state !== 'cleared') || undefined}>
							<span className="skill-map-node">{room.helped && <span className="skill-map-help" />}</span>
							{/* The goal is the title above, and an unexplored room has no name yet: marks only. */}
							{!room.goal && room.title && (
								<span className="map-rail-name">
									{room.title}
									{news?.roomId === room.id && <span key={news.text} className="map-rail-news">{news.text}</span>}
								</span>
							)}
						</span>
					))}
				</span>
			</button>
			<button type="button" className="map-strip" onClick={onOpen} aria-label={spoken}>
				<span className="map-strip-text" aria-hidden="true">
					{ready && !stripNews ? <span className="map-strip-ready">{readyWords}</span>
						: <span className="map-strip-room">{stripRoom?.title ?? mapTitle(map)}</span>}
					{stripNews && <span key={stripNews.text} className="map-strip-news">{stripNews.text.replace(/^Last answer: /u, '')}</span>}
				</span>
				<span className="map-strip-pips" aria-hidden="true">
					{[...rooms].reverse().map((room) => (
						<span key={room.id} data-room={room.state} data-here={room.here || undefined}
							data-checked={(room.visited && room.state !== 'cleared') || undefined} />
					))}
				</span>
				<span className="map-strip-more" aria-hidden="true">›</span>
			</button>
		</>
	);
}
