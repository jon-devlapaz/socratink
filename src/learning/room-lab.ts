import type { Context, Message, Tool } from '@earendil-works/pi-ai';
import { curatedById, type Curated, type CuratedCheck } from './curated-maps.ts';
import type { Complete } from './skill-map-grader.ts';

/** The room lab (Jon, 2026-12-16): one room as a DOOR and a TEACH mode. The door is a test that code owns: fixed
 * written questions, one yes or no per key idea, a clear pass or miss, and no teaching. A miss hands its gaps to
 * the teach mode, a tutor agent with tools; nothing said there counts. The door opens again on the next day, on
 * the room's other questions. Live door answers count on the saved map (door-checks.ts). */

export type LabRoom = { mapId: string; roomId: string; title: string; goal: string; topic: string;
	/** Two question sets, so a retry on a later day asks what the learner has not been taught on. */
	sets: readonly (readonly CuratedCheck[])[];
	curated: Curated };

export function labRoom(mapId: unknown, roomId: unknown): LabRoom | undefined {
	const curated = typeof mapId === 'string' ? curatedById(mapId) : undefined;
	const room = curated?.map.rooms.find((entry) => entry.id === roomId);
	const checks = room && curated!.checks.get(room.id);
	if (!curated || !room || !checks || checks.length < 2) return undefined;
	const half = Math.ceil(checks.length / 2);
	return { mapId: curated.id, roomId: room.id, title: room.title, goal: room.canDo, topic: curated.topic,
		sets: [checks.slice(0, half), checks.slice(half)], curated };
}

/** The door's questions for a try: tries alternate between the room's two sets. */
export const doorSet = (room: LabRoom, tries: number) => room.sets[tries % room.sets.length]!;

/** One door answer: which key ideas it states, and in a few words what it got wrong (for the tutor, never shown at the door). */
export type DoorGrade = { ideas: boolean[]; slip: string };
export type DoorAnswer = { prompt: string; answer: string; grade: DoorGrade };
/** A key idea the door did not see: the unit the teach mode works on. */
export type Gap = { prompt: string; idea: string; answer: string; slip: string };
export type DoorResult = { passed: boolean; gaps: Gap[] };

/** A pass is every key idea of every question. Anything less is a miss, and each idea not seen is a gap. */
export function doorResult(set: readonly CuratedCheck[], answers: readonly DoorAnswer[]): DoorResult {
	const gaps = set.flatMap((check, index) => {
		const given = answers[index];
		return check.keyIdeas.flatMap((idea, at) => given?.grade.ideas[at] === true ? []
			: [{ prompt: check.prompt, idea, answer: given?.answer ?? '', slip: given?.grade.slip ?? '' }]);
	});
	return { passed: answers.length === set.length && gaps.length === 0, gaps };
}

export { doorOpen } from './room-lab-day.ts';

/** `id` is the page's own name for a learner's message, so one sent again is known even when its words are not new. */
export type StoredTurn = { who: 'learner' | 'tutor'; text: string; cards?: TeachCard[]; id?: string };

/** What the server keeps for one learner and room (room-lab-store.ts): finished door tries, the answers of a try in
 * progress, and the tutor session after the last miss. Only code on the server writes it. */
export type LabRecord = {
	tries: { day: string; passed: boolean; gaps: Gap[] }[];
	door?: (Omit<DoorAnswer, 'prompt'> & { model?: string; afterTutor?: true })[];
	/** The saved copy chosen on entry, and the server time while its checks are being written. */
	home?: string;
	handedIn?: { day: string; at: string };
	taughtAt?: string;
	/** When the door's tutor helped (door-checks.ts, which bounds them). Older records also hold chat replies, `by` a message. */
	talk?: { by: string; at: string }[];
	teach?: { turns: StoredTurn[]; worked: number[] };
	/** A question of the learner's own, kept to come back (server/ask-again.ts). Such a row holds nothing else. */
	kept?: { id: string; conversationId: string; submissionId: string; question: string; at: string; back: string };
};
/** What the page gets: no key idea, no mark, the learner's own words on a question they just missed, and the door's questions only while a try is in progress. */
export type LabView = { title: string; goal: string; topic: string; count: number; questions?: string[]; door?: number;
	tries: { day: string; passed: boolean; gaps: { prompt: string; answer?: string }[] }[]; teach?: { turns: StoredTurn[]; worked: number[] } };

export function labView(room: LabRoom, record: LabRecord): LabView {
	const set = doorSet(room, record.tries.length);
	return { title: room.title, goal: room.goal, topic: room.topic, count: set.length,
		...(record.door ? { questions: set.map((check) => check.prompt), door: record.door.length } : {}),
		tries: record.tries.map(({ day, passed, gaps }, at) => ({ day, passed, gaps: gaps.map(({ prompt, answer }) => ({ prompt, ...(at === record.tries.length - 1 ? { answer } : {}) })) })),
		...(record.teach ? { teach: record.teach } : {}) };
}

const workedExampleMark = '[Worked example card]';
/** A stored turn as the tutor reads it back: its words, then what its cards showed. */
export const sessionTurn = (turn: StoredTurn): TeachTurn => ({ who: turn.who, text: [turn.text, ...(turn.cards ?? []).map((card) => card.kind === 'question'
	? `[Question card] ${card.text}` : `${workedExampleMark} ${card.title}: ${card.steps.join(' / ')}`)].filter(Boolean).join('\n') });

export const noAttempt: DoorGrade = { ideas: [], slip: 'The learner said they did not know.' };

/** Grades one door answer against its question's key ideas. Two tries at valid JSON; undefined when neither parses. */
export async function gradeDoorAnswer(complete: Complete, check: CuratedCheck, answer: string): Promise<DoorGrade | undefined> {
	const prompt = `You mark one answer on an entry test. For each key idea, say whether the answer states it. Accept any wording; judge meaning, not spelling. Be strict: an idea counts only if the answer actually states it, not if it is merely compatible with it.

Question: ${JSON.stringify(check.prompt)}
Key ideas: ${JSON.stringify(check.keyIdeas)}
Answer: ${JSON.stringify(answer)}

Reply with JSON only: {"ideas":[true or false for each key idea, in order],"slip":"at most 25 words on what the answer gets wrong or leaves out, or an empty string"}`;
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		const reply = await complete(prompt);
		try {
			const value = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) as { ideas?: unknown; slip?: unknown };
			if (Array.isArray(value.ideas) && value.ideas.length === check.keyIdeas.length && value.ideas.every((idea) => typeof idea === 'boolean')) {
				return { ideas: value.ideas, slip: typeof value.slip === 'string' ? value.slip.slice(0, 240) : '' };
			}
		} catch { /* asked once more */ }
	}
	return undefined;
}

// ---- Teach mode: a tutor agent with tools ----

export type TeachTurn = { who: 'learner' | 'tutor'; text: string };
type TeachCard = { kind: 'question'; text: string } | { kind: 'example'; title: string; steps: string[] };
export type TeachReply = { text: string; cards: TeachCard[]; worked: number[] };
/** One model call with tools: the route supplies it (room-lab-route.ts), a test supplies a stand-in. */
export type Converse = (context: Context) => Promise<{ content: readonly ({ type: 'text'; text: string } | { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> } | { type: string })[] }>;

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength });
const teachTools = (room: LabRoom): Tool[] => [
	{ name: 'read_room_notes', description: `Read the written notes of one room of this map: what the room is for, its short lesson and its assigned reading. Rooms: ${room.curated.map.rooms.map((entry) => entry.id).join(', ')}.`,
		parameters: { type: 'object', required: ['room'], additionalProperties: false, properties: { room: text(80) } } },
	{ name: 'ask_question', description: 'Put one question to the learner on a card. The card holds the question alone, in one or two sentences: write your feedback and any setup as your normal reply text first. Use it for every question you want an answer to. One per reply, and it ends your reply.',
		parameters: { type: 'object', required: ['question'], additionalProperties: false, properties: { question: text(400) } } },
	{ name: 'show_worked_example', description: 'Show a worked example on a card: a title and 2 to 5 short steps. Follow it with a question that makes the learner use it on a new case.',
		parameters: { type: 'object', required: ['title', 'steps'], additionalProperties: false, properties: { title: text(120), steps: { type: 'array', minItems: 2, maxItems: 5, items: text(300) } } } },
	{ name: 'mark_gap_worked', description: 'Record that the learner has now stated a gap\'s idea in their own words, without being handed it. Quote the learner\'s exact words as evidence; the app checks the quote.',
		parameters: { type: 'object', required: ['gap', 'evidence'], additionalProperties: false, properties: { gap: { type: 'integer', minimum: 1 }, evidence: text(400) } } },
];

function teachPrompt(room: LabRoom, gaps: readonly Gap[], worked: readonly number[]): string {
	return `You are a tutor, one to one with a learner in Socratink. They just took the entry test for the room "${room.title}" (${room.topic}) and did not pass. The room's goal: the learner can ${room.goal}.

Your job is that they come to understand what they missed, so that tomorrow they pass a new entry test on their own, on other questions. Nothing here is graded or counted. Teach the way a good paid tutor would.

What the test found (their gaps, numbered):
${gaps.map((gap, index) => `${index + 1}. ${worked.includes(index) ? '[worked] ' : ''}Question: ${gap.prompt}\n   They wrote: ${gap.answer ? JSON.stringify(gap.answer) : '(no answer)'}\n   Idea not shown: ${gap.idea}${gap.slip ? `\n   Marker's note: ${gap.slip}` : ''}`).join('\n')}

How to teach:
- Start from what they wrote. Quote their words, say plainly what holds and what does not, and why.
- Work one gap at a time. Keep them thinking: give a case, a contrast or a counterexample and ask what they make of it. When they are wrong, say so in plain words, then show why.
- When they are stuck or say they do not know, explain directly or show a worked example. Then have them use it on a new case.
- Use new cases of your own. Do not drill the test's own questions back at them.
- When they are wrong, do not hand over the answer at once. Give a smaller step, a contrast or a counterexample and let them try again. Explain it directly only when they say they do not know or have missed twice.
- A new case must need the idea, not a copy of the pattern you just showed. Do not put the answer inside the question.
- One question per reply, always through ask_question. Say your feedback in your reply text first; the card holds only the question. Ask one thing: never join two questions with "and".
- Speak to them as "you", never "the learner".
- Keep replies short: a few sentences, plain words, no praise they did not earn. Write plain text: no Markdown, no asterisks, no bullet lists.
- When their latest message states a gap's idea in their own words, on a case you had not just solved for them, call mark_gap_worked with their exact words. Never mark a gap from your words repeated back, from a bare "yes", from the answer that follows a worked example, or in a reply where you still have to correct them on that idea.
- ${worked.length >= gaps.length ? 'Every gap is worked. Tell them in one or two sentences what they now hold, once. After that, answer what they ask in a few sentences and ask no new question: the session is over.' : 'When every gap is worked, tell them in one or two sentences what they now hold, and stop asking.'}`;
}

const squash = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** One tutor reply: the model may call tools for a few rounds; code runs each tool and owns what counts. A gap is
 * marked only when the quoted evidence sits inside one of the learner's own messages. */
export async function teachReply(converse: Converse, room: LabRoom, gaps: readonly Gap[], turns: readonly TeachTurn[], workedBefore: readonly number[],
	rounds = 4): Promise<TeachReply | undefined> {
	const worked = new Set(workedBefore.filter((index) => index >= 0 && index < gaps.length));
	const lastTutor = turns.findLast((turn) => turn.who === 'tutor');
	const fresh: Fresh = { latest: turns.at(-1)?.who === 'learner' ? squash(turns.at(-1)!.text) : '', tutorWords: turns.filter((turn) => turn.who === 'tutor').map((turn) => squash(turn.text)),
		afterExample: lastTutor?.text.includes(workedExampleMark) === true };
	const transcript = turns.length === 0 ? 'The learner has just arrived from the test. Open the session.'
		: `The session so far:\n${turns.map((turn) => `${turn.who === 'learner' ? 'Learner' : 'You'}: ${turn.text}`).join('\n\n')}\n\nReply to the learner's last message.`;
	const messages: Message[] = [{ role: 'user', content: transcript, timestamp: Date.now() }];
	const said: string[] = [];
	const cards: TeachCard[] = [];
	for (let round = 0; round < rounds; round += 1) {
		const reply = await converse({ systemPrompt: teachPrompt(room, gaps, [...worked]), messages, tools: teachTools(room) });
		messages.push(reply as unknown as Message);
		const calls = [];
		for (const block of reply.content) {
			if (block.type === 'text' && 'text' in block && block.text.trim()) said.push(block.text.trim());
			if (block.type === 'toolCall' && 'name' in block) calls.push(block);
		}
		if (calls.length === 0) break;
		let asked = false;
		for (const call of calls) {
			const result = runTool(call.name, call.arguments, { room, gaps, worked, fresh, cards });
			asked ||= call.name === 'ask_question' && !result.isError;
			messages.push({ role: 'toolResult', toolCallId: call.id, toolName: call.name, content: [{ type: 'text', text: result.text }], isError: result.isError, timestamp: Date.now() });
		}
		// A question ends the reply: the learner answers next.
		if (asked) break;
	}
	// One question a reply: the last one asked stands.
	const lastQuestion = cards.findLast((card) => card.kind === 'question');
	const shown = cards.filter((card) => card.kind !== 'question' || card === lastQuestion);
	if (said.length === 0 && shown.length === 0) return undefined;
	return { text: said.join('\n\n'), cards: shown, worked: [...worked].sort((a, b) => a - b) };
}

/** What a "worked" mark is checked against: the learner's latest message, what the tutor has said, and whether the
 * tutor's last turn showed a worked example. */
type Fresh = { latest: string; tutorWords: readonly string[]; afterExample: boolean };
type ToolState = { room: LabRoom; gaps: readonly Gap[]; worked: Set<number>; fresh: Fresh; cards: TeachCard[] };
function runTool(name: string, args: Record<string, unknown>, state: ToolState): { text: string; isError: boolean } {
	const fail = (why: string) => ({ text: why, isError: true });
	if (name === 'read_room_notes') {
		const room = state.room.curated.map.rooms.find((entry) => entry.id === args.room);
		if (!room) return fail('No such room.');
		const reading = state.room.curated.readings.get(room.id);
		return { isError: false, text: JSON.stringify({ title: room.title, goal: room.canDo, lesson: state.room.curated.lessons.get(room.id) ?? null,
			reading: reading ? `${reading.title}, ${reading.author}, ${reading.section}` : null }) };
	}
	if (name === 'ask_question') {
		if (typeof args.question !== 'string' || !args.question.trim()) return fail('Give the question.');
		if (state.worked.size >= state.gaps.length) return fail('Not shown: every gap is worked and the session is over. Answer what they asked and ask no new question.');
		if ((args.question.match(/\?/g) ?? []).length > 1) return fail('Not shown: the card holds one question. Ask the one thing you most need answered.');
		state.cards.push({ kind: 'question', text: args.question.trim() });
		return { isError: false, text: 'Shown to the learner. Your reply ends here.' };
	}
	if (name === 'show_worked_example') {
		const steps = Array.isArray(args.steps) ? args.steps.filter((step): step is string => typeof step === 'string' && step.trim() !== '') : [];
		if (typeof args.title !== 'string' || steps.length < 2) return fail('Give a title and at least two steps.');
		state.cards.push({ kind: 'example', title: args.title.trim(), steps: steps.slice(0, 5) });
		return { isError: false, text: 'Shown to the learner. Now ask them to use it on a new case.' };
	}
	if (name === 'mark_gap_worked') {
		const index = typeof args.gap === 'number' ? args.gap - 1 : -1;
		if (!state.gaps[index]) return fail('No gap has that number.');
		const evidence = typeof args.evidence === 'string' ? squash(args.evidence) : '';
		if (evidence.length < 8 || !state.fresh.latest.includes(evidence)) return fail('Not recorded: the evidence must be the learner\'s exact words from their latest message.');
		if (state.fresh.tutorWords.some((words) => words.includes(evidence))) return fail('Not recorded: those are your own words repeated back. Ask a new case and wait for the idea in their words.');
		if (state.fresh.afterExample) return fail('Not recorded: they have just followed your worked example. Ask one more new case with no steps shown, then record it.');
		state.worked.add(index);
		const left = state.gaps.length - state.worked.size;
		return { isError: false, text: left === 0 ? 'Recorded. Every gap is worked: close the session.' : `Recorded. ${left} left.` };
	}
	return fail('No such tool.');
}
