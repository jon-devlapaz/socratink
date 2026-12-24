import { explainQuestion } from '../src/learning/learner-text.ts';
import { drawPageRoom } from '../src/learning/skill-map.ts';

/** One page, a goal read from it and the page line that goal rests on, for the one-room map tests. `sentinel` is found
 * only in the line, so a test can tell that the line, and nothing near it, reached or stayed out of a place. */
export const sentinel = 'zyxwv';
export const pageGoal = 'Explain why a cell swells in fresh water';
export const pageLine = `Water crosses the ${sentinel} membrane toward the side that holds more salt.`;
export const pageText = `Osmosis\n\nA cell sits in water. ${pageLine} A cell in fresh water gains water until its wall pushes back.`;

/** The one-room map of that goal, built the way the app builds it. */
export function pageMap({ goal = pageGoal, line = pageLine } = {}) {
	const drawn = drawPageRoom({ goal, question: explainQuestion(goal), line });
	if (!drawn.ok) throw new Error(drawn.problems.join('\n'));
	return drawn.value;
}
