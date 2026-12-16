#!/usr/bin/env node
// Scripted tutor model for verification runs. It stands in only for the model
// provider (the OpenAI-compatible endpoint behind JON_LOCAL_BASE_URL); the app,
// durable engine, SSE stream and browser stay real.
//
//   node fake-model.mjs <port-file>
//
// Replies stream word by word. A message containing CARDJSON gets a
// present_question call written as JSON text (#164); the app's correction for
// it gets the real call. A message containing MARKJSON gets only a
// mark_reveal input written as JSON text; the correction for it gets the real
// call, then the hint. A message containing MIDJSON gets prose, then a
// mark_reveal input written as JSON text, then a question, in one reply
// (paired eval run 48467513487). A message containing ASKTWICE gets text that ends on
// a question and then a real card asking it again, in one message (#163).
// A message containing LISTTWICE gets a question with its choices listed in
// text; the app's unboxed correction for it gets the real card (#163).
// A message containing FULLANSWER gets an unrequested full_answer reveal, so
// the app shows a consent card. Pressing See it gets the same reveal with a
// reworded target, as the live tutor did in the skill map dogfood.
// A message containing SKILLTOOL first calls a tool named `skill` that the app
// does not offer, then writes the usual reply after the harness error.
// A tutor request whose system note says where the learner will use the map (map-use.ts) gets a reply that
// names it, so a journey can see the note reached the model.
// A placement grade prompt (src/learning/placement.ts) gets a JSON grade set by the answer's length:
// under 30 characters wrong, under 80 partial, else correct. It proves the path, not the grading.
// A room grade prompt (src/learning/skill-map-grader.ts) that names its one room gets a JSON grade for that room:
// correct on the learner's own, or wrong when the answer says WRONG. It proves that an answer reaches the map, not
// the grading. A grade prompt that names no room gets no grade, so journeys that seed their own checks keep them.
// A tutor request whose step note (step.ts) says Socratink shows a room's written question, or ends the room, under the
// reply gets feedback only, as the real tutor is told to write. The question or the ending on the page is the app's own.
// Control it over HTTP on the same port:
//   POST /control/hold             the next replies pause after their first words
//   POST /control/release          finish every held reply
//   POST /control/fail-grades?n=2  the next n room grade calls fail with HTTP 400, as a provider error does
//   POST /control/slow-grades?ms=1500  every room grade call answers after this wait (0 = at once)
//   GET  /control/calls            {"calls": n, "held": n, "grades": n, "failedGrades": n}
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const wordMs = Number(process.env.FAKE_MODEL_WORD_MS ?? 35);
const replies = [
	'Good place to start. Before we go further, tell me what you already believe about it.\n\nWhat do you expect would happen first, and why?',
	'That is a reasonable guess. Notice that your answer depends on one assumption you have not said out loud.\n\nWhich assumption is it?',
	'You are close. Try to say it in one sentence, using your own words rather than a definition.\n\nWhat would that sentence be?',
];
const long = Array.from({ length: 12 }, (_, i) =>
	`Paragraph ${i + 1}. This is a deliberately long scripted reply so the transcript has to scroll past the composer.`).join('\n\n')
	+ '\n\nWhich paragraph surprised you most?';

const card = { prompt: 'After checking the middle element, which half do you search next?',
	choices: ['The left half only', 'The whole list again'], reasoning: true };
const askTwice = 'Each check halves the list. Which half do you search after checking the middle?';
const listTwice = 'Each check halves the list. Which half do you search next?\n\n- The left half only\n- The whole list again';
const cardJson = `Each check halves the list.\n\n${JSON.stringify(card)}`;
const mark = { kind: 'hint', target: 'Why ice floats on water' };
const markHint = 'Compare how tightly the molecules pack in ice and in liquid water.\n\nWhat happens to the spacing when water freezes?';
const fullAnswer = 'The base case is n == 0. Each call subtracts 2, so h(4) reaches 0 and h(3) skips past it to -1 and never stops.';

let calls = 0;
let grades = 0;
let failGrades = 0;
let failedGrades = 0;
let slowGrades = 0;
let holding = false;
const held = new Set();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function lastUserText(body) {
	const messages = body.messages ?? [];
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		if (messages[i].role !== 'user') continue;
		const content = messages[i].content;
		return typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join(' ');
	}
	return '';
}

const server = createServer(async (request, response) => {
	let raw = '';
	for await (const chunk of request) raw += chunk;
	if (request.url === '/control/hold') { holding = true; response.end('{"holding":true}'); return; }
	if (request.url === '/control/release') {
		holding = false;
		for (const release of held) release();
		held.clear();
		response.end('{"holding":false}');
		return;
	}
	if (request.url === '/control/calls') { response.end(JSON.stringify({ calls, held: held.size, grades, failedGrades })); return; }
	if (request.url.startsWith('/control/fail-grades')) {
		failGrades = Number(new URL(request.url, 'http://x').searchParams.get('n') ?? 1);
		response.end(JSON.stringify({ failGrades }));
		return;
	}
	if (request.url.startsWith('/control/slow-grades')) {
		slowGrades = Number(new URL(request.url, 'http://x').searchParams.get('ms') ?? 0);
		response.end(JSON.stringify({ slowGrades }));
		return;
	}
	if (request.url !== '/v1/chat/completions') { response.writeHead(404); response.end(); return; }

	const body = JSON.parse(raw);
	calls += 1;
	const learner = lastUserText(body);
	const twice = /\bASKTWICE\b/.test(learner);
	const markCorrection = learner.startsWith('Your reply wrote the mark_reveal input as JSON text');
	const marked = markCorrection && body.messages?.at(-1)?.role === 'tool';
	const seeIt = /: See it$/.test(learner.trim());
	const reveal = (/\bFULLANSWER\b/.test(learner) || seeIt) && body.messages?.at(-1)?.role !== 'tool';
	// The gauntlet grader (gauntlet-content.ts): every key point is met unless the answer says MISS or MISCON.
	const gauntlet = learner.startsWith('You check one answer against written key points') && (() => {
		const points = JSON.parse(learner.match(/^Key points: (.*)$/m)?.[1] ?? '[]');
		const answer = learner.match(/^Learner's answer: (.*)$/m)?.[1] ?? '';
		const miss = /MISS|MISCON/.test(answer);
		return JSON.stringify({ points: points.map(() => !miss), misconception: /MISCON/.test(answer) });
	})();
	const system = (body.messages ?? []).filter((message) => message.role === 'system' || message.role === 'developer')
		.map((message) => typeof message.content === 'string' ? message.content : (message.content ?? []).map((part) => part.text ?? '').join(' ')).join('\n');
	const use = system.match(/the learner said where they will use this: "([^"]*)"/)?.[1];
	const placed = /placement question/.test(learner) && learner.match(/Learner's answer:\n"""\n([\s\S]*?)\n"""/)?.[1];
	const gradedRoom = learner.startsWith('You grade one learner answer') && learner.match(/roomId: must be "([^"]+)"/)?.[1];
	if (gradedRoom) grades += 1;
	if (gradedRoom && slowGrades > 0) await sleep(slowGrades);
	if (gradedRoom && failGrades > 0) {
		failGrades -= 1;
		failedGrades += 1;
		response.writeHead(400, { 'content-type': 'application/json' });
		response.end(JSON.stringify({ error: { message: 'Scripted grade failure', type: 'invalid_request_error' } }));
		return;
	}
	const scriptedRoom = /Socratink shows the room's next written question under your reply|Socratink ends the room under your reply|under your reply, for practice/.test(system);
	const graded = gradedRoom && JSON.stringify({ roomId: gradedRoom, kind: 'recall', unprompted: true, aided: false,
		result: /\bWRONG\b/.test(learner.match(/Learner's answer:\n"""\n([\s\S]*?)\n"""/)?.[1] ?? '') ? 'wrong' : 'correct' });
	const text = graded ? graded : (/\bFULLANSWER\b/.test(learner) || seeIt) ? fullAnswer : marked ? markHint : /\bMARKJSON\b/.test(learner) ? JSON.stringify(mark)
		: /\bMIDJSON\b/.test(learner) && !learner.startsWith('Your reply') ? `Close.\n\n${JSON.stringify(mark)} ${markHint}`
		: /\bLONG\b/.test(learner) ? long : /\bCARDJSON\b/.test(learner) ? cardJson
		: twice ? askTwice : /\bLISTTWICE\b/.test(learner) ? listTwice
		: gauntlet ? gauntlet
		: typeof placed === 'string' ? JSON.stringify({ result: placed.length < 30 ? 'wrong' : placed.length < 80 ? 'partial' : 'correct' })
		: use ? `Take it to ${use}.\n\nWhere would this idea show up there first?`
		: /Socratink shows it again under your reply/.test(system) ? 'Here is one thing to look at: what the question gives you to start from.'
		: scriptedRoom ? 'That holds up. You put the main idea in your own words.'
		: replies[(calls - 1) % replies.length];
	const id = `scripted_${calls}`;
	response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache',
		'x-routed-via': encodeURIComponent('scripted/verify-model') });
	const chunk = (delta, finish = null) => response.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk',
		created: 0, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
	if (/\bSKILLTOOL\b/.test(learner) && body.messages?.at(-1)?.role !== 'tool') {
		chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `${id}_skill`, type: 'function',
			function: { name: 'skill', arguments: '{"name":"socratic-tutor"}' } }] });
		chunk({}, 'tool_calls');
		response.end('data: [DONE]\n\n');
		return;
	}
	if (learner.startsWith('Your reply wrote the question card as JSON text') || learner.startsWith('Those options must be boxed')
		|| (markCorrection && !marked) || reveal) {
		const [name, args] = reveal ? ['mark_reveal', { kind: 'full_answer', target: seeIt ? 'Name the base case' : 'Find the base case' }]
			: markCorrection ? ['mark_reveal', mark] : ['present_question', card];
		chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `${id}_call`, type: 'function',
			function: { name, arguments: JSON.stringify(args) } }] });
		chunk({}, 'tool_calls');
		response.end('data: [DONE]\n\n');
		return;
	}
	chunk({ role: 'assistant', content: '' });
	const words = text.split(/(?<= )/);
	for (const [index, word] of words.entries()) {
		if (response.destroyed) return;
		chunk({ content: word });
		if (index === 3 && holding) await new Promise((resolve) => held.add(resolve));
		await sleep(wordMs);
	}
	if (twice) chunk({ tool_calls: [{ index: 0, id: `${id}_card`, type: 'function',
		function: { name: 'present_question', arguments: JSON.stringify(card) } }] });
	chunk({}, twice ? 'tool_calls' : 'stop');
	response.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [],
		usage: { prompt_tokens: 8, completion_tokens: words.length, total_tokens: 8 + words.length } })}\n\n`);
	response.end('data: [DONE]\n\n');
});

server.listen(0, '127.0.0.1', () => writeFileSync(process.argv[2], String(server.address().port)));
