// The short tutor beside today's in rooms from the learner's own page (experiments/2026-12-29-page-tutor.md).
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only page-tutor --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 5 --max-dollars 10
//
// Both versions run in the app's real engine with page rooms on. They differ in one engine option, `roomTutor`, and so in the model it brings. The first
// chat is played with fixed words, the marks are fixed, and only the reply to the chat's last message is live.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { learnerVisibleText } from '../../src/learning/learner-text.ts';
import { writtenEnding, writtenQuestion } from '../../src/learning/step.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { project } from '../../src/server/durable/browser-projection.ts';
import type { EngineOptions, ModelConfig } from '../../src/server/durable/contract.ts';
import { openEngine } from '../../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../../src/server/skill-map-store.ts';
import { cardOf, textOf } from './checks.ts';
import { pages, type PageChat } from './page-chats.ts';
import { settled } from './run.ts';
import { openFixedWords, ProviderFailure, readable, replyOf, type Seen, type ShortReply } from './short-tutor.ts';
import type { callLedger } from './spend.ts';

export const pageVersions = ['today', 'short'] as const;
export type PageVersion = typeof pageVersions[number];
export type PageReply = { question: string; key: string[]; reply: ShortReply };
export type PageSet = { chat: string; run: number; question: string; key: string[]; replies: Partial<Record<PageVersion, ShortReply>> };

const results = { right: 'correct', 'half right': 'partial', 'not right': 'wrong' } as const;
/** What the app's grader would send back for a mark. A message that was no try has none, and the grader skips it. */
const graded = (mark: { result: keyof typeof results } | undefined) =>
	mark ? JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: results[mark.result] }) : '{"skip": true}';
const threeDays = 3 * 24 * 60 * 60 * 1000;

/** A reply as the browser shows it: without the words it hides, such as a tutor's note to itself (chat-turns.ts). */
export const shown = (reply: Parameters<typeof readable>[0], under: string) => learnerVisibleText(readable(reply, under)).trim();

type OwnPage = { name: string; text: string; goal: string; line: string };
type OnCall = (seen: Seen) => void;

/** The app's real engine with page rooms on. Every reply is played from fixed words until `atLast` holds the chat's id; the next one is live. */
export async function openPlayed(design: Pick<EngineOptions, 'roomTutor' | 'shortOpening'>, live: ModelConfig, onCall: OnCall = () => {}) {
	await mkdir('.cache', { recursive: true });
	const directory = await mkdtemp(resolve('.cache/page-tutor-'));
	const fixed = await openFixedWords();
	/** The chats whose next reply is live, and those a live call failed in. */
	const atLast = new Set<string>();
	const broken = new Set<string>();
	const work: Promise<unknown>[] = [];
	const models = new Map<string, string>();
	const trace: EngineOptions['trace'] = { recordInvite: async () => {}, close: async () => {}, record: async ({ name, spanId, conversationId, attributes }) => {
		if (name === 'gen_ai.start') models.set(spanId, String(attributes['gen_ai.request.model']));
		if (name !== 'gen_ai.end' || models.get(spanId) === 'fixed') return;
		const failed = attributes['error.type'] !== undefined;
		if (failed && conversationId) broken.add(conversationId);
		const count = (key: string) => Number(attributes[key] ?? 0);
		onCall({ model: models.get(spanId)!, end: failed ? 'broken' : 'answered', usage: { input: count('gen_ai.usage.input_tokens'), output: count('gen_ai.usage.output_tokens'),
			cacheRead: count('socratink.usage.cache_read_tokens'), cacheWrite: count('socratink.usage.cache_write_tokens') } });
	} };
	const saved = createSqliteSkillMapStore(join(directory, 'maps.sqlite'));
	/** A later check needs a first answer that is days old, so these chats read their results three days back. */
	const store = new Proxy(saved, { get: (target, name) => {
		if (name !== 'mapChecks') { const value: unknown = Reflect.get(target, name); return typeof value === 'function' ? value.bind(target) : value; }
		return async (...args: Parameters<typeof saved.mapChecks>) => (await target.mapChecks(...args))
			.map((check) => args[0].startsWith('eval-check-') ? { ...check, at: new Date(Date.parse(check.at) - threeDays).toISOString() } : check);
	} });
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: store, curatedMaps: true, pageRooms: true, ...design, trace,
		// Only the tutor's own reply is live. Every other job, such as the grader, is played.
		resolveModel: async (id, _selection, role) => role && role !== 'room' ? fixed.config(`${id} ${role}`) : atLast.has(id) ? live : fixed.config(id),
		keepAlive: (promise) => { work.push(promise); } });
	const drain = async () => { for (let seen = -1; seen !== work.length;) { seen = work.length; await Promise.allSettled(work); } };
	const send = async (id: string, text: string, mark?: Parameters<typeof graded>[0], goal?: OwnPage) => {
		fixed.say(`${id} grader`, { text: graded(mark) });
		const started = Date.now();
		const submissionId = await engine.submit(id, text, undefined, undefined, undefined, undefined, undefined, goal && { id: 'page', name: goal.name, text: goal.text }, goal?.line);
		const state = await settled(engine, id, submissionId, 180_000);
		const ms = Date.now() - started;
		await drain();
		const submission = state.submissions.find((entry) => entry.id === submissionId);
		if (!submission?.outcome || (submission.outcome !== 'completed' && broken.has(id))) throw new ProviderFailure(`The turn ended ${submission?.outcome ?? 'on its time limit'}.`);
		if (submission.outcome !== 'completed' && !atLast.has(id)) throw new Error(`An earlier turn, played with fixed words, ended ${submission.outcome}.`);
		// A model that answered and left the learner nothing to read is kept, as an empty reply.
		return { reply: submission.outcome === 'completed' ? project(id, state).messages.find((message) => message.submissionId === submissionId && message.role === 'assistant') : undefined, ms,
			step: submission.step, short: submission.short === true };
	};
	/** An earlier turn of the chat, with the tutor's words given. */
	const played = async (id: string, text: string, tutor: string, mark?: Parameters<typeof graded>[0], goal?: OwnPage) => {
		fixed.say(id, { text: tutor });
		const { reply, step, short } = await send(id, text, mark, goal);
		if (!textOf(reply).startsWith(tutor)) throw new Error(`${id}: an earlier reply did not play as written: ${JSON.stringify(textOf(reply))}`);
		return { step, short };
	};
	return { store, atLast, send, played, async close() {
		await drain();
		await engine.close();
		await saved.close();
		await fixed.close();
		await rm(directory, { recursive: true, force: true });
	} };
}

/** One version of the app. `ask` plays the chat's first part, sends its last message to the live model, and returns what the learner reads. */
async function openPages(version: PageVersion, live: ModelConfig, onCall?: OnCall) {
	const { store, atLast, send, played: play, close } = await openPlayed({ roomTutor: version === 'short' }, live, onCall);
	return {
		close,
		async ask(chat: PageChat, tag: string): Promise<PageReply> {
			const page = pages[chat.page];
			const owner = `eval-${chat.moment}-${chat.id}-${tag}`;
			const id = `${owner}:first`;
			const played = (text: string, tutor: string, mark?: Parameters<typeof graded>[0], goal?: OwnPage) => play(id, text, tutor, mark, goal);
			const [opening, guess, second, reason, last] = page.talk;
			await played(page.goal, opening, undefined, page);
			await played(guess, second);
			const { step: asked } = await played(reason, last);
			if (asked?.kind !== 'room-ask') throw new Error(`${chat.id}: the first chat did not reach its explain question.`);
			let own = id;
			if (chat.first) {
				const { step } = await played(chat.first.learner, chat.first.tutor, chat.first);
				if (step?.kind !== 'room-next') throw new Error(`${chat.id}: the first answer did not count as one.`);
			}
			if (chat.moment === 'check' || chat.moment === 'practice') {
				const map = await store.latestMap(id, [owner]);
				if (!map) throw new Error(`${chat.id}: the first answer left no map.`);
				await store.saveMap(id, { ...map, version: map.version + 1, kept: new Date(Date.now() - (chat.moment === 'check' ? threeDays : 0)).toISOString() });
				own = `${owner}:visit`;
				await store.linkMap(own, id, 'page-1', new Date(), chat.moment === 'check' ? 'due' : 'practice');
			}
			atLast.add(own);
			const sent = await send(own, chat.say, chat.mark);
			if (!sent.step) throw new Error(`${chat.id}: the last message has no step.`);
			if (sent.short !== (version === 'short')) throw new Error(`${chat.id}: the ${version} version was answered by the other tutor.`);
			const about = writtenQuestion(sent.step);
			const seen = { question: about?.question ?? '', key: about?.keyIdeas ?? [] };
			const card = cardOf(sent.reply);
			if (card?.kind !== 'reveal-consent') {
				const under = writtenEnding(sent.step) ?? '';
				return { ...seen, reply: replyOf(shown(sent.reply, under), under, sent.ms) };
			}
			const pressed = await send(own, formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]));
			const under = (pressed.step && writtenEnding(pressed.step)) ?? writtenEnding(sent.step) ?? '';
			return { ...seen, reply: replyOf(shown(sent.reply, under), under, sent.ms + pressed.ms, shown(pressed.reply, under)) };
		},
	};
}

/** Every chat `runs` times on both versions. One line a set goes to `print`, because the result file can't be downloaded from the cloud. */
type Sides = { runs: number; sonnet: ModelConfig; opus: ModelConfig; ledger?: ReturnType<typeof callLedger>; print: (line: string) => void };
export const runPages = ({ chats, ...sides }: Sides & { chats: readonly PageChat[] }): Promise<PageSet[]> => runSets(chats, openPages, sides);

/** The same for any chats: `open` starts one version of the app, whose `ask` writes the live reply. */
export async function runSets<Chat extends { id: string }>(chats: readonly Chat[],
	open: (version: PageVersion, live: ModelConfig, onCall: OnCall) => Promise<{ ask: (chat: Chat, tag: string) => Promise<PageReply>; close: () => Promise<void> }>,
	{ runs, sonnet, opus, ledger, print }: Sides): Promise<PageSet[]> {
	const calls: Record<PageVersion, number> = { today: 0, short: 0 };
	const again: Record<PageVersion, number> = { today: 0, short: 0 };
	const seen = (version: PageVersion) => ({ model, usage, end }: Seen) => {
		ledger?.ended(model, usage, end);
		calls[version] += 1;
	};
	const apps = { today: await open('today', sonnet, seen('today')), short: await open('short', opus, seen('short')) };
	const jobs = Array.from({ length: runs }, (_, run) => chats.map((chat) => ({ chat, run: run + 1 }))).flat();
	const sets: PageSet[] = [];
	// A provider that fails is asked again, twice at most. A reply lost after that leaves the set incomplete.
	const tried = async (version: PageVersion, chat: Chat, run: number): Promise<PageReply | undefined> => {
		for (let attempt = 1; attempt <= 3; attempt += 1) {
			if (attempt > 1) again[version] += 1;
			try { return await apps[version].ask(chat, `${run}-${attempt}`); } catch (error) {
				print(`${chat.id} run ${run} ${version}, try ${attempt}: ${(error as Error).message}`);
				if (ledger?.refused() || !(error instanceof ProviderFailure)) return undefined;
			}
		}
		return undefined;
	};
	try {
		await Promise.all(Array.from({ length: 6 }, async () => {
			for (let job = jobs.shift(); job; job = jobs.shift()) {
				const { chat, run } = job;
				const [today, short] = await Promise.all(pageVersions.map((version) => tried(version, chat, run)));
				const about = today ?? short;
				if (!about) continue;
				const set: PageSet = { chat: chat.id, run, question: about.question, key: about.key, replies: { ...(today ? { today: today.reply } : {}), ...(short ? { short: short.reply } : {}) } };
				sets.push(set);
				print(`SET ${JSON.stringify(set)}`);
			}
		}));
	} finally { await Promise.all(pageVersions.map((version) => apps[version].close())); }
	for (const version of pageVersions) {
		const all = sets.flatMap(({ replies }) => replies[version] ? [replies[version]] : []);
		const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
		print(`${version.padEnd(5)} ${all.length}/${chats.length * runs} replies | ${calls[version]} model calls | median ${middle(all.map(({ words }) => words))} words, ${middle(all.map(({ ms }) => ms))} ms | behind a See it card ${all.filter(({ seeIt }) => seeIt !== undefined).length} | with a question of its own ${all.filter(({ asks }) => asks).length} | empty ${all.filter(({ text }) => !text).length} | asked again after a provider failure ${again[version]}`);
	}
	if (sets.length < chats.length * runs || sets.some(({ replies }) => pageVersions.some((version) => !replies[version]))) print('INCOMPLETE: some replies are missing, so do not judge this run.');
	return sets;
}
