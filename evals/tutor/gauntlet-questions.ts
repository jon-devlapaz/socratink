// `node evals/tutor/gauntlet-questions.ts --live`: are model-written gauntlet listeners good enough to turn rooms gold?
// Pre-registered in experiments/2026-12-08-gauntlet-questions.md. For every room of the two library maps outside
// Jon's dogfood (recursion, base-rates), the writer (src/learning/gauntlet-writer.ts) writes all five listeners.
// Round trip per listener: the model answers the first question from what the room taught (lesson and key ideas), and once more as a
// learner who holds the listener's misconception; the gauntlet grader grades both. The lesson answer should pass
// and the misconception answer should fail. It also writes a blind-read sheet: 20 written listeners mixed with the
// 5 hand-written opportunity cost listeners (outside the dogfood maps), with the key in the JSON only.
//
// Model: the production tutor, SOCRATINK_TUTOR_MODEL (gpt-6.2-sol if unset) with JON_LOCAL_API_KEY, as the
// gauntlet route uses in production. It checks the key with one free request first. Paid: run it only through
// the tutor-eval workflow (suite gauntlet-questions), which Jon approves.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { modelConfig } from '../../src/inference/index.ts';
import { resolveChatModel } from '../../src/inference/operator.ts';
import { curatedAtHome } from '../../src/learning/curated-maps.ts';
import { gauntletTopics, gradeAgainst, type ListenerContent } from '../../src/learning/gauntlet-content.ts';
import { writeListener, type RoomBrief } from '../../src/learning/gauntlet-writer.ts';
import { curatedHomeId } from '../../src/learning/placement-view.ts';
import type { Complete } from '../../src/learning/skill-map-grader.ts';
import { completeWith } from '../../src/server/skill-map-judge.ts';
import { loadEvalEnvironment } from './credential.ts';
import { keyProblem } from './skill-map-early.ts';

const maps = ['recursion', 'base-rates'] as const;
const listenersPerRoom = 5;
const blindWritten = 20;
const parallel = 5;

export type Row = { map: string; room: string; listener: number; ms: number; content?: ListenerContent;
	lessonAnswer?: string; lessonPassed?: boolean; misconceptionAnswer?: string; misconceptionFailed?: boolean; problem?: string };

/** A small seeded shuffle, so the blind sheet is the same for the same rows. */
export function shuffle<T>(items: readonly T[], seed: number): T[] {
	const out = [...items];
	let state = seed >>> 0;
	for (let index = out.length - 1; index > 0; index -= 1) {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		const pick = state % (index + 1);
		[out[index], out[pick]] = [out[pick]!, out[index]!];
	}
	return out;
}

const passes = (grade: { points: boolean[]; misconception: boolean } | undefined) =>
	grade ? grade.points.length > 0 && grade.points.every(Boolean) && !grade.misconception : undefined;

export async function roundTrip(complete: Complete, brief: RoomBrief, listener: number): Promise<Omit<Row, 'map' | 'room' | 'listener'>> {
	const start = Date.now();
	const content = await writeListener(complete, brief, listener).catch(() => undefined);
	if (!content) return { ms: Date.now() - start, problem: 'unwritten' };
	// The answerer gets what the room taught, the same grounding the writer had: the lesson and key ideas when
	// there are any (run 1 gave rooms without a lesson only the can-do line, so their misses said little).
	const taught = [brief.lesson && `Lesson: ${JSON.stringify(brief.lesson)}`, brief.keyIdeas?.length && `Key ideas: ${JSON.stringify(brief.keyIdeas)}`,
		`The learner can: ${JSON.stringify(brief.canDo)}`].filter(Boolean).join('\n');
	const lessonAnswer = (await complete(`Answer this question in two to four plain sentences, as a learner who studied only what this room taught and understood it. Do not add facts it does not support.
${taught}
Question: ${JSON.stringify(content.ask.text)}
Reply with the answer only.`)).trim();
	const misconceptionAnswer = (await complete(`Answer this question in two to four plain sentences, as a learner who sincerely believes this mistake: ${JSON.stringify(content.misconception)}. Let the mistake show in your answer.
Question: ${JSON.stringify(content.ask.text)}
Reply with the answer only.`)).trim();
	const [lessonGrade, misconceptionGrade] = await Promise.all([
		gradeAgainst(complete, content.ask, content.misconception, lessonAnswer),
		gradeAgainst(complete, content.ask, content.misconception, misconceptionAnswer)]);
	const misconceptionPassed = passes(misconceptionGrade);
	return { ms: Date.now() - start, content, lessonAnswer, lessonPassed: passes(lessonGrade), misconceptionAnswer,
		misconceptionFailed: misconceptionPassed === undefined ? undefined : !misconceptionPassed };
}

export function blindSheet(rows: Row[]) {
	const written = shuffle(rows.filter((row) => row.content), 20261208).slice(0, blindWritten)
		.map((row) => ({ source: `written ${row.map}/${row.room}#${row.listener + 1}`, room: row.room, content: row.content! }));
	const handWritten = gauntletTopics['opportunity-cost'].listeners.map((content, index) => ({ source: `hand-written opportunity-cost#${index + 1}`, room: 'opportunity-cost', content }));
	const items = shuffle([...written, ...handWritten], 8).map((item, index) => ({ code: `G${String(index + 1).padStart(2, '0')}`, ...item }));
	const sheet = ['# Gauntlet listeners, blind read', '',
		'For each item, mark: wrong Teach line (W), key point not needed (K), question the lesson cannot answer (Q), or OK.', '',
		...items.flatMap(({ code, content }) => [`## ${code}: ${content.who}`, `- Asks: ${content.ask.text}`,
			...content.ask.points.map((point) => `  - Key point: ${point}`), `- Misconception: ${content.misconception}`, `- Teach: ${content.teach}`,
			`- Asks again: ${content.again.text}`, ...content.again.points.map((point) => `  - Key point: ${point}`), '- Mark:', ''])].join('\n');
	return { sheet, key: items.map(({ code, source }) => ({ code, source })) };
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false } } });
	if (!values.live) {
		console.log('This test calls the production tutor model. Run it through the tutor-eval workflow, suite gauntlet-questions.');
		process.exit(2);
	}
	const loaded = loadEvalEnvironment();
	// JON_LOCAL_BASE_URL points at another route, such as the scripted model of a free dry run.
	if (!process.env.JON_LOCAL_BASE_URL) process.env.SOCRATINK_TUTOR_MODEL ||= 'gpt-6.2-sol';
	const operator = resolveChatModel(process.env);
	if (!operator) {
		console.error('No JON_LOCAL_API_KEY. The workflow sets it from the OPENAI_API_KEY secret.');
		process.exit(2);
	}
	const config = modelConfig(operator);
	const problem = await keyProblem(config);
	if (problem) {
		console.error(`Not run: ${problem}`);
		process.exit(2);
	}
	console.log(`Env files: ${loaded.join(', ') || 'none'}. Model: ${config.modelId}. Key check: accepted.`);
	const complete = completeWith(config);
	const jobs = maps.flatMap((id) => {
		const curated = curatedAtHome(curatedHomeId('eval', id))!;
		return curated.map.rooms.flatMap((room) => Array.from({ length: listenersPerRoom }, (_, listener) => ({ map: id, room: room.id, listener,
			brief: { topic: curated.topic, title: room.title, canDo: room.canDo, lesson: curated.lessons.get(room.id),
				keyIdeas: curated.checks.get(room.id)?.flatMap((check) => check.keyIdeas) } satisfies RoomBrief })));
	});
	console.log(`${jobs.length} listeners, about ${jobs.length * 5} calls.`);
	const rows: Row[] = [];
	for (let at = 0; at < jobs.length; at += parallel) {
		const batch: Row[] = await Promise.all(jobs.slice(at, at + parallel).map(async ({ map, room, listener, brief }) => ({ map, room, listener,
			...await roundTrip(complete, brief, listener).catch((error: Error): Omit<Row, 'map' | 'room' | 'listener'> => ({ ms: 0, problem: error.message })) })));
		for (const row of batch) {
			rows.push(row);
			console.log(`${row.map}/${row.room}#${row.listener + 1}: ${row.problem ?? `lesson ${row.lessonPassed ? 'passed' : 'missed'}, misconception ${row.misconceptionFailed ? 'failed' : 'passed'}`} (${row.ms} ms)`);
			// A miss in full, so it can be read from the job log when the artifact cannot be downloaded.
			if (row.content && (!row.lessonPassed || !row.misconceptionFailed)) {
				console.log(`  ${JSON.stringify({ ask: row.content.ask, misconception: row.content.misconception, lessonAnswer: row.lessonAnswer, misconceptionAnswer: row.misconceptionAnswer })}`);
			}
		}
	}
	const count = (test: (row: Row) => boolean | undefined) => rows.filter((row) => test(row) === true).length;
	const totals = { listeners: rows.length, written: count((row) => Boolean(row.content)), lessonPassed: count((row) => row.lessonPassed),
		misconceptionFailed: count((row) => row.misconceptionFailed), medianMs: rows.map((row) => row.ms).sort((a, b) => a - b)[Math.floor(rows.length / 2)] };
	const { sheet, key } = blindSheet(rows);
	await mkdir('.cache/tutor-eval', { recursive: true });
	const stamp = new Date().toISOString().replace(/[:.]/gu, '-');
	await writeFile(`.cache/tutor-eval/gauntlet-questions-${stamp}.json`, JSON.stringify({ model: config.modelId, totals, key, rows }, null, 2));
	await writeFile(`.cache/tutor-eval/gauntlet-blind-read-${stamp}.md`, sheet);
	console.log(`Totals: ${JSON.stringify(totals)}`);
}

if (process.argv[1]?.endsWith('evals/tutor/gauntlet-questions.ts')) await main();
