import { Button } from '@/components/ui/button';

const starters = ['I want to understand', 'I’m stuck on', 'I’m teaching'];

/** The draft opened with `starter`: it replaces an opener the draft already has,
 * or comes before the learner's own words, and ends with one space (#248). */
export function withStarter(draft: string, starter: string): string {
	const words = draft.trimStart();
	const opener = starters.find((candidate) => words === candidate || words.startsWith(`${candidate} `));
	const rest = opener === undefined ? words : words.slice(opener.length).trimStart();
	return `${starter} ${rest}`;
}

export function Intro() {
	return (
		<section className="intro" aria-labelledby="intro-title">
			<h1 id="intro-title">What do you want to learn?</h1>
			<p>
				Name a topic, a problem you’re stuck on, or something you have to teach.
			</p>
		</section>
	);
}

/** How a lesson goes, shown on Home so the page reads as a place to be taught and checked, not a
 * prompt box (2026-12-03 "looks like ChatGPT" review). Map shows only when the server keeps maps. */
const loop = [
	['Guess', 'Say what you think first.'],
	['Learn', 'Your tutor fills the gap.'],
	['Check', 'Later, show it on your own.'],
	['Map', 'Every room you clear stays on your map.'],
] as const;

export function IntroStarters({ onSelect, maps = false }: { onSelect: (starter: string) => void; maps?: boolean }) {
	return (
		<>
			<IntroStarterList onSelect={onSelect} />
			<ol className="intro-loop" aria-label="How a lesson goes">
				{loop.filter(([step]) => maps || step !== 'Map').map(([step, text]) => (
					<li key={step}><strong>{step}</strong> {text}</li>
				))}
			</ol>
		</>
	);
}

function IntroStarterList({ onSelect }: { onSelect: (starter: string) => void }) {
	return (
		<ul className="intro-starters" aria-label="Ways to start">
			{starters.map((starter) => (
				<li key={starter}>
					<Button variant="outline" className="intro-starter" type="button" onClick={() => onSelect(starter)}>
						{starter}…
					</Button>
				</li>
			))}
		</ul>
	);
}
