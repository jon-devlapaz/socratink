import { Button } from '@/components/ui/button';

const starters = ['I want to understand', 'I’m stuck on', 'I’m teaching'];
/** Short pill text, so Home stays a few words; the pill still inserts the full phrase (fable critique 2026-12-03). */
const starterLabels: Record<string, string> = { 'I want to understand': 'Understand', 'I’m stuck on': 'Stuck on', 'I’m teaching': 'Teaching' };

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
				Guess first, learn, then show it on your own.
			</p>
		</section>
	);
}

export function IntroStarters({ onSelect }: { onSelect: (starter: string) => void }) {
	return (
		<ul className="intro-starters" aria-label="Ways to start">
			{starters.map((starter) => (
				<li key={starter}>
					<Button variant="outline" className="intro-starter" type="button" aria-label={`${starter}…`} onClick={() => onSelect(starter)}>
						{starterLabels[starter]}…
					</Button>
				</li>
			))}
		</ul>
	);
}
