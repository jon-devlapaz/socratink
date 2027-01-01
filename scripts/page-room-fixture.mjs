import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

/** That map as the app stores it with the explain question: its learner has not put it on their map (keep-route.ts). */
export const askedMap = (made) => ({ ...pageMap(made), kept: null });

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

/** A fake provider for a whole engine. A request is a judge call when it is one message that starts 'You plan' or 'You
 * grade', so grade calls and tutor calls never take each other's reply. `judge(prompt)` answers it, at once or as a promise; undefined fails it.
 * The tutor takes its replies from `script` in order, then asks one plain question. A reply is its words, `{ fails: true }`,
 * `{ holds: words }` (it shows the words, or each of a list in turn, then waits to be stopped), `{ streams: list }` (each in turn, then it ends) or `{ calls: name, input }` (a tool call, after the words in `says` if any, after which the
 * tutor is asked again). A request for the page line of a typed goal, or for the key of one with no page, is `pick(prompt)`'s to answer: the reply, undefined to fail
 * it, or a promise of either. `picks` keeps those prompts. `requests` keeps each tutor request's body. `settle` waits for every reply and grade begun so far. */
export async function engineFixture({ script = [], judge = () => undefined, pick = () => '{"none":true}' }, run) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-page-room-engine-'));
	const prompts = [];
	const requests = [];
	const picks = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const last = messages.at(-1);
		const prompt = typeof last.content === 'string' ? last.content : (last.content ?? []).map((part) => part.text ?? '').join('');
		const judging = messages.length === 1 && /^You (plan|grade)/.test(prompt);
		const picking = messages.length === 1 && /^<(?:document|goal)>/u.test(prompt);
		if (picking) picks.push(prompt);
		else if (judging) prompts.push(prompt);
		else requests.push(body);
		const reply = picking ? await pick(prompt) : judging ? await judge(prompt) : script.length ? script.shift() : 'What do you think happens next?';
		// A refused request is not sent again, so a failed reply fails at once.
		if (reply === undefined || reply.fails) { response.writeHead(400, { 'content-type': 'application/json' }); response.end('{"error":{"message":"Refused."}}'); return; }
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta, finish_reason = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		if (reply.holds) {
			for (const words of [reply.holds].flat()) { emit({ role: 'assistant', content: words }); await delay(300); }
			return;
		}
		// A reply that comes in pieces and then ends, so a test can read it while it runs.
		if (reply.streams) {
			for (const words of reply.streams) { emit({ role: 'assistant', content: words }); await delay(300); }
			emit({}, 'stop');
			response.end('data: [DONE]\n\n');
			return;
		}
		if (reply.says) emit({ role: 'assistant', content: reply.says });
		if (reply.calls) emit({ role: 'assistant', tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: reply.calls, arguments: JSON.stringify(reply.input) } }] });
		else emit({ role: 'assistant', content: reply });
		emit({}, reply.calls ? 'tool_calls' : 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const config = { provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
		contextWindow: 128000, maxTokens: 4096 };
	const background = [];
	const options = { target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, resolveModel: async () => config,
		keepAlive: (work) => background.push(work) };
	// A reply adds its grade to the list before it ends.
	const settle = async () => { for (let seen = -1; seen !== background.length;) { seen = background.length; await Promise.all(background); } };
	try { await run({ options, prompts, requests, picks, settle }); }
	finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); }
}
