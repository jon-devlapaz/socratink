import { Button } from '@/components/ui/button';
import { mapTitle, type MapView } from '../learning/skill-map-view.ts';
import { layoutMap } from './skill-map-layout.ts';

type MapRailProps = { map: MapView; news?: string; onOpen: () => void };

/** The learner's map kept in view beside the conversation, so the chat reads as a step on a path,
 * not a chat log (2026-12-03 "looks like ChatGPT" review). Wide screens get a rail in the left
 * margin; narrower ones a strip under the header. Both open the full map page. */
export function MapRail({ map, news, onOpen }: MapRailProps) {
	const byId = new Map(map.rooms.map((room) => [room.id, room]));
	const rooms = layoutMap(map).rooms.map((place) => byId.get(place.id)!);
	const here = map.rooms.find((room) => room.here);
	const count = `${map.clearedCount} of ${map.rooms.length}`;
	return (
		<>
			<aside className="map-rail" aria-label="Your map">
				<p className="map-rail-title">{mapTitle(map)}</p>
				<p className="map-rail-count">{count} rooms cleared</p>
				<ol className="map-rail-rooms" aria-label="Rooms, goal first">
					{rooms.map((room) => (
						<li key={room.id} data-room={room.state} data-here={room.here || undefined}
							data-checked={(room.visited && room.state !== 'cleared') || undefined}>
							<span className="skill-map-node" aria-hidden="true">{room.helped && <span className="skill-map-help" />}</span>
							<span className="map-rail-name">
								{room.title ?? 'Unexplored'}
								{room.here && <span className="map-rail-here">You are here</span>}
							</span>
						</li>
					))}
				</ol>
				{news && <p className="map-rail-news" role="status">{news}</p>}
				<Button variant="link" type="button" className="map-rail-open" onClick={onOpen}>Open full map</Button>
			</aside>
			<button type="button" className="map-strip" onClick={onOpen}
				aria-label={`Your map. ${here?.title ? `You are in ${here.title}. ` : ''}${count} rooms cleared.${news ? ` ${news}` : ''}`}>
				<span className="map-strip-text">
					{news && <span key={news} className="map-strip-news">{news}</span>}
					<span key={`room-${news ?? ''}`} className="map-strip-room" data-after-news={news ? '' : undefined}>{here?.title ?? mapTitle(map)}</span>
				</span>
				<span className="map-strip-count">{count}</span>
				<span className="map-strip-pips" aria-hidden="true">
					{[...rooms].reverse().map((room) => (
						<span key={room.id} data-room={room.state} data-here={room.here || undefined}
							data-checked={(room.visited && room.state !== 'cleared') || undefined} />
					))}
				</span>
			</button>
		</>
	);
}
