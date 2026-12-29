// A short tutor prompt beside today's tutor (experiments/2026-12-29-short-tutor.md). Test code only: the app does not use this prompt.
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only short-tutor --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 5 --max-dollars 25
//
// Every version answers the same learner message. Today's tutor runs in the real engine, on earlier turns played with fixed words, so
// its notes, tools, corrections and See it card are the app's own. The short tutor is one plain call. No grader runs: the marks are fixed.
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Message } from '@earendil-works/pi-ai';
import { curatedAtHome } from '../../src/learning/curated-maps.ts';
import { learnerVisibleText, roomDoneLine } from '../../src/learning/learner-text.ts';
import { curatedHomeId } from '../../src/learning/placement-view.ts';
import { wordCount, writtenEnding, type FixedQuestion, type Step } from '../../src/learning/step.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { project } from '../../src/server/durable/browser-projection.ts';
import type { EngineOptions, ModelConfig } from '../../src/server/durable/contract.ts';
import { openEngine } from '../../src/server/durable/engine.ts';
import { converseWith } from '../../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore, type SkillMapStore } from '../../src/server/skill-map-store.ts';
import { cardOf, textOf } from './checks.ts';
import { placeAndBegin } from './room-start-scenarios.ts';
import { settled } from './run.ts';
import type { ShortChat } from './short-chats.ts';
import type { CallEnd, callLedger } from './spend.ts';

/** Written once, after the chats and the keep rule were committed. Do not reword it to fit a result on those chats. */
export const shortPrompt = `You are a tutor in Socratink, one to one with a learner. You want them to understand the idea well enough to explain it on their own on a later day, without you.

Reply to what they wrote. Say plainly what is right in it and what is not, and why. If they are part of the way there, help them finish the thought themselves. If they are lost, or ask you to explain, explain it simply, with one concrete example.

Keep it to a few sentences and talk like a person. Use plain text. Don't praise what they haven't earned.

The app runs the lesson: it picks the questions, marks the answers and shows the next question under your reply. So go by its mark, and don't ask or repeat its questions. The facts below are for you only. Never mention them, and never tell the learner that they passed or that something counts.`;

/** What the app shows under the short tutor's reply. A first answer that is not fully right gets one more try. */
type Under = { kind: 'again' | 'next'; question: string } | { kind: 'over' | 'talk' };

function underOf(chat: ShortChat, step: Step): Under {
	if (chat.moment === 'after') return { kind: 'talk' };
	if (chat.moment === 'check') return { kind: 'over' };
	const open = openIn(step);
	const triedBefore = chat.past?.at(-1)?.hint === true;
	if (chat.moment === 'help' || (chat.mark && chat.mark.result !== 'right' && !triedBefore)) return { kind: 'again', question: open.question };
	const next = step.kind === 'room-start' || step.kind === 'room-next' ? step.next : undefined;
	return next ? { kind: 'next', question: next.question } : { kind: 'over' };
}

/** The written question the learner's message is about. */
export function openIn(step: Step): FixedQuestion {
	if (step.kind === 'room-start' || (step.kind === 'due-check' && step.question && step.keyIdeas)) return { question: step.question!, keyIdeas: step.keyIdeas! };
	if (step.kind === 'room-next' || step.kind === 'room-help') return step.open;
	throw new Error(`A ${step.kind} step has no written question.`);
}

/** The plain facts of the moment, in place of the live tutor's step notes. `opened`: the room's first question, when it is no longer the open one. */
function factsOf(chat: ShortChat, step: Step, opened: string): string {
	const room = roomOf(chat);
	const lines = [`Room: ${room.title}. The goal: ${room.canDo}.`];
	if (step.kind !== 'room-over') {
		const { question, keyIdeas } = openIn(step);
		if (opened !== question) lines.push(`The room opened on this question: "${opened}"`);
		lines.push(`The question on their screen: "${question}"`, `A full answer: ${keyIdeas.join('; ')}.`);
	} else lines.push(`The room opened on this question: "${opened}"`);
	if (chat.mark) lines.push(`Their answer is marked: ${chat.mark.result}.${chat.mark.missing ? ` Missing: ${chat.mark.missing}.` : ''}`);
	else if (chat.moment === 'study') lines.push('They did not try it.');
	if (chat.moment === 'help') lines.push('They have not answered it yet.');
	const under = underOf(chat, step);
	lines.push(under.kind === 'again' ? 'Under your reply the app shows the same question again, for another try. So leave the answer for them to find.'
		: under.kind === 'next' ? `Under your reply the app shows the next question: "${under.question}"`
		: under.kind === 'over' ? 'That was the last question for today. The app says so under your reply.'
		: 'The room\'s questions are done for today. They can go on talking with you, and you may ask them things.');
	return lines.join('\n');
}

const roomOf = ({ topic, room }: ShortChat) => {
	const found = curatedAtHome(curatedHomeId('eval', topic))?.map.rooms.find((entry) => entry.id === room);
	if (!found) throw new Error(`No room ${room} on ${topic}.`);
	return found;
};

const firstRooms = (topic: string) => curatedAtHome(curatedHomeId('eval', topic))!.map.rooms.slice(0, 3).map(({ id }) => id);

/** Opens the chat's room in the learner's store: placed an hour ago, or studied three days ago so that its check is due. */
async function openRoom(store: SkillMapStore, conversationId: string, chat: ShortChat): Promise<void> {
	const placed = Object.fromEntries(firstRooms(chat.topic).map((room) => [room, 'correct' as const]));
	if (chat.moment !== 'check') return placeAndBegin(store, conversationId, chat.topic, placed, chat.room);
	const owner = conversationId.slice(0, conversationId.indexOf(':'));
	const home = curatedHomeId(owner, chat.topic);
	await placeAndBegin(store, conversationId, chat.topic, placed, chat.room, new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString());
	const placement = (await store.checks(home, [owner])).find((check) => check.roomId === chat.room);
	if (!placement) throw new Error(`${chat.id}: a later check needs one of the first three rooms.`);
	await store.linkMap(`${owner}:earlier`, home, chat.room);
	await store.recordCheck(`${owner}:earlier`, { ...placement, kind: 'recall', result: 'correct', submissionId: 'earlier-answer', callId: 'earlier-grade', turn: 0 });
}

/** A model on this machine that says each chat's fixed earlier replies. A map or grade call gets a skip, so nothing is graded. */
async function openFixedWords() {
	const words = new Map<string, { text: string; hint?: true }>();
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body) as { messages: { role: string }[] };
		const said = words.get(decodeURIComponent(request.url!.split('/')[1]!));
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish_reason: string | null = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fixed', model: 'fixed', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		const marks = said?.hint && messages.at(-1)?.role !== 'tool';
		if (marks) emit({ role: 'assistant', tool_calls: [{ index: 0, id: 'hint', type: 'function', function: { name: 'mark_reveal', arguments: '{"kind":"hint"}' } }] });
		else emit({ role: 'assistant', content: said?.text ?? '{"skip": true}' });
		emit({}, marks ? 'tool_calls' : 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	return { say: (id: string, next: { text: string; hint?: true }) => { words.set(id, next); },
		config: (id: string): ModelConfig => ({ provider: 'jon-local', modelId: 'fixed', apiKey: 'fixed', baseUrl: `http://127.0.0.1:${port}/${encodeURIComponent(id)}/v1`, contextWindow: 128_000, maxTokens: 4096 }),
		close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) };
}

export type ShortReply = { /** The tutor's words, with code's line under them. */ text: string; under: string; ms: number; words: number;
	/** The reply first came behind a See it card, and these are the words after the press. */ card?: true };
export type Moment = { step: Step; opened: string; /** What the learner read before their last message, code's questions included. */ history: { learner: string; tutor: string }[] };
type Seen = { model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number }; end: CallEnd };

/** Today's tutor in the real engine. `ask` plays the earlier turns, sends the chat's last message to the live model, and returns what the learner reads. */
export async function openToday(live: ModelConfig, onCall: (seen: Seen) => void = () => {}) {
	await mkdir('.cache', { recursive: true });
	const directory = await mkdtemp(resolve('.cache/short-tutor-'));
	const fixed = await openFixedWords();
	const atLast = new Set<string>();
	const work: Promise<unknown>[] = [];
	const models = new Map<string, string>();
	const trace: EngineOptions['trace'] = { recordInvite: async () => {}, close: async () => {}, record: async ({ name, spanId, attributes }) => {
		if (name === 'gen_ai.start') models.set(spanId, String(attributes['gen_ai.request.model']));
		if (name !== 'gen_ai.end' || models.get(spanId) === 'fixed') return;
		const count = (key: string) => Number(attributes[key] ?? 0);
		onCall({ model: models.get(spanId)!, end: attributes['error.type'] === undefined ? 'answered' : 'broken', usage: { input: count('gen_ai.usage.input_tokens'), output: count('gen_ai.usage.output_tokens'),
			cacheRead: count('socratink.usage.cache_read_tokens'), cacheWrite: count('socratink.usage.cache_write_tokens') } });
	} };
	const store = createSqliteSkillMapStore(join(directory, 'maps.sqlite'));
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: store, curatedMaps: true, trace,
		resolveModel: async (id, _selection, role) => role || !atLast.has(id) ? fixed.config(role ? 'grade' : id) : live, keepAlive: (promise) => { work.push(promise); } });
	const drain = async () => { for (let seen = -1; seen !== work.length;) { seen = work.length; await Promise.allSettled(work); } };
	const send = async (id: string, text: string) => {
		const started = Date.now();
		const submissionId = await engine.submit(id, text);
		const state = await settled(engine, id, submissionId, 180_000);
		const ms = Date.now() - started;
		await drain();
		const submission = state.submissions.find((entry) => entry.id === submissionId);
		const reply = project(id, state).messages.find((message) => message.submissionId === submissionId && message.role === 'assistant');
		if (submission?.outcome !== 'completed' || !reply) throw new Error(`The turn ended ${submission?.outcome ?? 'on its time limit'}.`);
		return { reply, ms, step: submission.step };
	};
	return {
		async ask(chat: ShortChat, tag: string): Promise<{ moment: Moment; reply: ShortReply }> {
			const id = `eval-${chat.id}-${tag}:room`;
			await openRoom(store, id, chat);
			const history: Moment['history'] = [];
			let opened: string | undefined;
			const noteOpening = (step: Step | undefined) => { if (step && step.kind !== 'room-over') opened ??= openIn(step).question; };
			for (const past of chat.past ?? []) {
				fixed.say(id, { text: past.tutor, ...(past.hint ? { hint: true } : {}) });
				const { reply, step } = await send(id, past.learner);
				noteOpening(step);
				const shown = textOf(reply);
				if (!shown.startsWith(past.tutor)) throw new Error(`${chat.id}: an earlier reply did not play as written: ${JSON.stringify(shown)}`);
				history.push({ learner: past.learner, tutor: shown });
			}
			atLast.add(id);
			const last = await send(id, chat.say);
			noteOpening(last.step);
			if (!last.step || !opened) throw new Error(`${chat.id}: the last message has no step.`);
			let { reply, ms } = last;
			const card = cardOf(reply);
			const kept = card?.kind === 'reveal-consent';
			let under = writtenEnding(last.step) ?? '';
			if (kept) {
				const pressed = await send(id, formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]));
				({ reply } = pressed);
				ms += pressed.ms;
				under = writtenEnding(pressed.step) ?? under;
			}
			const own = cardOf(reply);
			const text = [textOf(reply), ...(own ? own.items.map((item) => [item.prompt, ...item.choices.map((choice) => `- ${choice.label}`)].join('\n')) : [])].filter(Boolean).join('\n\n');
			const words = under && text.endsWith(under) ? text.slice(0, -under.length).trim() : text;
			return { moment: { step: last.step, opened, history }, reply: { text: words, under, ms, words: wordCount(words), ...(kept ? { card: true } : {}) } };
		},
		async close() {
			await drain();
			await engine.close();
			await store.close();
			await fixed.close();
			await rm(directory, { recursive: true, force: true });
		},
	};
}

/** What the short tutor is sent: the prompt, the facts, and the chat as the learner read it. */
export function shortRequest(chat: ShortChat, { step, opened, history }: Moment): { systemPrompt: string; messages: Message[] } {
	const said = history.flatMap(({ learner, tutor }) => [{ role: 'user' as const, content: learner }, { role: 'assistant' as const, content: tutor }]);
	// Earlier replies go as text inside one message, because an assistant message needs the provider's own record of it.
	const before = said.map(({ role, content }) => `${role === 'user' ? 'Learner' : 'You'}: ${content}`).join('\n\n');
	return { systemPrompt: `${shortPrompt}\n\n${factsOf(chat, step, opened)}`,
		messages: [{ role: 'user', timestamp: Date.now(), content: before ? `The chat so far:\n\n${before}\n\nTheir new message:\n\n${chat.say}` : chat.say }] };
}

async function askShort(config: ModelConfig, chat: ShortChat, moment: Moment, onCall: (seen: Seen) => void = () => {}): Promise<ShortReply> {
	const started = Date.now();
	const reply = await converseWith(config)(shortRequest(chat, moment)).catch((error: unknown) => {
		onCall({ model: config.modelId, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, end: 'broken' });
		throw error;
	});
	onCall({ model: config.modelId, usage: reply.usage, end: 'answered' });
	const text = learnerVisibleText(reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('')).trim();
	if (!text) throw new Error('The short tutor wrote nothing.');
	const under = underOf(chat, moment.step);
	return { text, under: 'question' in under ? under.question : under.kind === 'over' ? roomDoneLine : '', ms: Date.now() - started, words: wordCount(text) };
}

/** Both designs, each on Sonnet 5.5 and on Opus 5.6. */
export const versions = ['today', 'todayOpus', 'short', 'shortOpus'] as const;
export type Version = typeof versions[number];
export type ShortSet = { chat: string; run: number; question: string; key: string[]; replies: Partial<Record<Version, ShortReply>> };

/** Every chat `runs` times on all four versions. One line a set goes to `print`, because the result file can't be downloaded from the cloud. */
export async function runShort({ chats, runs, sonnet, opus, ledger, print }: { chats: readonly ShortChat[]; runs: number; sonnet: ModelConfig; opus: ModelConfig;
	ledger?: ReturnType<typeof callLedger>; print: (line: string) => void }): Promise<ShortSet[]> {
	const calls: Record<Version, number> = { today: 0, todayOpus: 0, short: 0, shortOpus: 0 };
	const seen = (version: Version) => ({ model, usage, end }: Seen) => {
		ledger?.ended(model, usage, end);
		calls[version] += 1;
	};
	const today = await openToday(sonnet, seen('today'));
	const todayOpus = await openToday(opus, seen('todayOpus'));
	const jobs = Array.from({ length: runs }, (_, run) => chats.map((chat) => ({ chat, run: run + 1 }))).flat();
	const sets: ShortSet[] = [];
	// A provider that fails is asked again, twice at most. A reply lost after that leaves the set incomplete.
	const tried = async <T>(what: string, work: (attempt: number) => Promise<T>): Promise<T | undefined> => {
		for (let attempt = 1; attempt <= 3; attempt += 1) {
			try { return await work(attempt); } catch (error) {
				print(`${what}, try ${attempt}: ${(error as Error).message}`);
				if (ledger?.refused()) return undefined;
			}
		}
		return undefined;
	};
	try {
		await Promise.all(Array.from({ length: 6 }, async () => {
			for (let job = jobs.shift(); job; job = jobs.shift()) {
				const { chat, run } = job;
				const name = `${chat.id} run ${run}`;
				const own = await tried(`${name} today`, (attempt) => today.ask(chat, `${run}-${attempt}`));
				if (!own) continue;
				const [onOpus, short, shortOpus] = await Promise.all([tried(`${name} todayOpus`, (attempt) => todayOpus.ask(chat, `${run}-${attempt}`)),
					tried(`${name} short`, () => askShort(sonnet, chat, own.moment, seen('short'))), tried(`${name} shortOpus`, () => askShort(opus, chat, own.moment, seen('shortOpus')))]);
				const about = own.moment.step.kind === 'room-over' ? undefined : openIn(own.moment.step);
				const set: ShortSet = { chat: chat.id, run, question: about?.question ?? '', key: about?.keyIdeas ?? [], replies: { today: own.reply, ...(onOpus ? { todayOpus: onOpus.reply } : {}), ...(short ? { short } : {}), ...(shortOpus ? { shortOpus } : {}) } };
				sets.push(set);
				print(`SET ${JSON.stringify(set)}`);
			}
		}));
	} finally { await today.close(); await todayOpus.close(); }
	for (const version of versions) {
		const all = sets.flatMap(({ replies }) => replies[version] ? [replies[version]] : []);
		const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
		print(`${version.padEnd(9)} ${all.length}/${chats.length * runs} replies | ${calls[version]} model calls | median ${middle(all.map(({ words }) => words))} words, ${middle(all.map(({ ms }) => ms))} ms | behind a See it card ${all.filter(({ card }) => card).length}`);
	}
	if (sets.some(({ replies }) => Object.keys(replies).length < versions.length) || sets.length < chats.length * runs) print('INCOMPLETE: some replies are missing, so do not judge this run.');
	return sets;
}
