import { explainQuestion } from '../src/learning/learner-text.ts';
import { drawPageRoom } from '../src/learning/skill-map.ts';
import { withWrittenEnding } from '../src/learning/step.ts';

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

/** The steps code stores on the message whose reply asks the explain question, and on the answer to it (room-start.ts). */
const ask = { question: explainQuestion(pageGoal), keyIdeas: [pageLine] };
export const roomAsk = { kind: 'room-ask', roomId: 'page-1', roomTitle: pageGoal, ask };
export const explainStep = { kind: 'room-next', roomTitle: pageGoal, open: ask };

/** A model that answers map prompts with `map` and every other prompt with `grade`, and keeps every prompt. */
export function fakeModel({ map = '{"skip": true}', grade = {} } = {}) {
	const prompts = [];
	const graded = typeof grade === 'string' ? grade
		: JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', ...grade });
	return { prompts, complete: async (prompt) => { prompts.push(prompt); return prompt.startsWith('You plan a skill map') ? map : graded; } };
}

/** A chat as the live snapshot holds it, one entry a turn, with ids '1', '2' and on. A finished reply to a step ends on the
 * words code puts under it (projection.ts). `data` is the reply's marks; every other field goes on the submission. */
export function pageSnapshot(...turns) {
	const submissions = [];
	const messages = [];
	turns.forEach(({ reply = '', data, outcome = 'completed', ...sent }, index) => {
		const id = String(index + 1);
		submissions.push({ id, outcome, ...sent });
		messages.push({ role: 'user', submissionId: id, text: sent.text }, { role: 'assistant', submissionId: id,
			text: outcome === 'completed' ? withWrittenEnding(reply, sent.step) : reply, ...(data ? { data } : {}) });
	});
	return { revision: 1, submissions, messages };
}
