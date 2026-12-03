import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { drawMap, recordCheck, type Check, type CheckSource, type RoomReveal, type SkillMap } from './skill-map.ts';

/** Judges one learner answer in its own model call, outside the tutor, so every answer gets a
 * judgment whether or not the tutor remembers to record one (#290 slice 2; the paid probe of a
 * tutor-called record_check recorded 1 answer in 15). Code validates the reply with recordCheck. */

export type Complete = (prompt: string) => Promise<string>;
export type GradeContext = {
	map: SkillMap; checks: readonly Check[]; reveals: readonly RoomReveal[];
	/** The tutor message the learner answered. */
	question: string; answer: string; submissionId: string; callId: string; turn: number; at: string;
	/** The learner pressed the card's I don't know. A typed "I don't know" is found from the answer itself. */
	dontKnow?: boolean;
	/** The model the grader asks; stamped on the check with the grader version. */
	model?: string;
	/** Code's own view of help before the answer, stored on the check unchanged. */
	seenHelp?: boolean;
};

/** Names this grader's prompt and rules on every check it makes. Change it whenever graderPrompt or
 * gradeAnswer changes how answers are judged; a test pins the prompt to this version. */
export const graderVersion = 'grade-2026-12-01';
/** Names the map drafter's prompt on the placement checks it makes, as graderVersion does for grades. */
export const drafterVersion = 'draft-2026-12-01';

/** A whole message that only says the learner doesn't know or gives up. An attempt alongside it,
 * such as "I don't know, maybe it stops at zero?", is an answer and is graded as one. */
export function saysDontKnow(answer: string): boolean {
	const words = answer.toLowerCase().replace(/[’']/gu, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().replace(/\s+/gu, ' ');
	return /^(?:(?:honestly|sorry|um+|hmm+|uh+|no|ok|okay) )*(?:i (?:really |honestly )?(?:dont|do not) know|i (?:really )?(?:have )?no (?:idea|clue)|no (?:idea|clue)|idk|dunno|i give up|im stuck|i am stuck|not sure|im not sure|i am not sure|i cant remember|i dont remember)(?: (?:sorry|honestly|at all|tbh|anymore|what is it|whats the answer|can you tell me|this one|here|yet))*$/u.test(words);
}
export type Grade = { ok: true; check: Check; attempts: number } | { ok: true; skipped: true; attempts: number }
	| { ok: false; problems: string[]; attempts: number };

export function graderPrompt(map: SkillMap, question: string, answer: string): string {
	const card = answer.startsWith(questionnaireAnswerPrefix);
	return `You grade one learner answer for a tutoring app. Reply with one JSON object and nothing else.
If the learner's message does not try to answer a question about the subject (a greeting, a request, a question of their own, a choice of topic), reply {"skip": true}.

Skill map rooms (id: title. what the learner can do there):
${map.rooms.map((room) => `- ${room.id}: ${room.title}. ${room.canDo}`).join('\n')}

Tutor's message:
"""
${question}
"""

Learner's answer:
"""
${answer}
"""

Fields:
- roomId: the id of the one room the answer is about.
- kind: recall (states a fact or definition), explain (says why or how), apply (uses the idea on a case), predict (says what will happen), defend (argues for a choice) or teach_back (explains it as if teaching).
- unprompted: true unless the tutor's message already named the idea the answer gives.
- aided: true if the tutor's message gave a hint, an example of the answer or the answer itself.
- result: correct, partial or wrong. Judge the content, not the confidence of the wording.
${card ? '- reasoned: true if the learner wrote reasoning for the choice and it is sound.\n' : ''}- misconception: only when result is wrong or partial and a clear wrong idea shows, that idea in your own words, at most 140 characters.
Add no other fields.`;
}

/** The first JSON object in a reply, allowing a fenced block. */
export function parseGrade(reply: string): unknown {
	const start = reply.indexOf('{');
	const end = reply.lastIndexOf('}');
	if (start < 0 || end < start) return undefined;
	try { return JSON.parse(reply.slice(start, end + 1)); } catch { return undefined; }
}

/** Grades an answer; on a reply that fails validation, asks once more with the problems named. */
export async function gradeAnswer(complete: Complete, context: GradeContext): Promise<Grade> {
	const prompt = graderPrompt(context.map, context.question, context.answer);
	const response = context.answer.startsWith(questionnaireAnswerPrefix) ? 'card' : 'free';
	const dontKnow = context.dontKnow === true || saysDontKnow(context.answer);
	let problems: string[] = [];
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		const reply = await complete(attempt === 1 ? prompt
			: `${prompt}\n\nYour last reply was rejected: ${problems.join(' ')} Reply again with a corrected JSON object.`);
		const parsed = parseGrade(reply);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			problems = ['The reply was not a JSON object.'];
			continue;
		}
		if ((parsed as { skip?: unknown }).skip === true) return { ok: true, skipped: true, attempts: attempt };
		// Code knows "I don't know" better than the model: it is wrong, names no misconception, and never lowers a level.
		const input: Record<string, unknown> = { ...parsed, response };
		if (dontKnow) {
			delete input.misconception;
			Object.assign(input, { result: 'wrong', dontKnow: true });
		}
		const judged = recordCheck(input, { map: context.map, checks: context.checks, reveals: context.reveals,
			submissionId: context.submissionId, callId: context.callId, turn: context.turn, at: context.at,
			...(context.model ? { by: { grader: graderVersion, model: context.model } satisfies CheckSource } : {}),
			...(context.seenHelp === undefined ? {} : { seenHelp: context.seenHelp }) });
		if (judged.ok) return { ok: true, check: judged.value, attempts: attempt };
		problems = judged.problems;
	}
	return { ok: false, problems, attempts: 2 };
}

/** One learner message and the tutor's reply to it. */
export type Exchange = { learner: string; tutor?: string };
type Placement = { turn: number; roomId: string; result: 'correct' | 'partial' | 'wrong' };

/** True when a tutor reply shows the socratic-tutor skill's text map: a fenced block with level bars
 * such as "3/5" on at least two lines. The skill shows its first map once the diagnostic ends. */
export function showsSkillMap(text: string): boolean {
	return [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/gu)]
		.some(([, block]) => block!.split('\n').filter((line) => /\b[0-5]\s*\/\s*5\b/u.test(line)).length >= 2);
}

function mapPrompt(exchanges: readonly Exchange[], previous?: SkillMap): string {
	const turns = exchanges.map(({ learner, tutor }, index) =>
		`Turn ${index + 1}\nLearner: ${learner}${tutor === undefined ? '' : `\nTutor: ${tutor}`}`).join('\n---\n');
	return `You plan a skill map for a tutoring app. Reply with one JSON object and nothing else.
The conversation so far:
"""
${turns}
"""

If no learning goal is clear yet, reply {"skip": true}. Otherwise reply:
{"goal": "...", "rooms": [{"id": "...", "title": "...", "canDo": "..."}], "doors": [{"from": "...", "to": "..."}], "placements": [{"turn": 2, "roomId": "...", "result": "partial"}]}
- goal: what the learner wants to be able to do, at most 200 characters.
- rooms: 4 to 10 skills on the way to the goal. When the tutor showed a skill map, use its subskills as the rooms, in its words. id is lowercase letters, digits and hyphens. title is at most 60 characters. canDo says what the learner can do once the room is cleared, at most 140 characters. Exactly one room, the last skill, has "goal": true.
- doors: "from" is a skill that "to" needs first. No cycles, and every room must lead to the goal room through doors.
- placements: one for each learner answer to a tutor question that tested one room: the turn number of the answer, that room's id, and whether the answer was correct, partial or wrong. Leave out messages that answer no question. Never place a room that no answer tested.
${previous ? `- This replaces an earlier map. Keep these ids for rooms that stay the same: ${previous.rooms.map((room) => room.id).join(', ')}.\n` : ''}Add no other fields.`;
}

export type Draft = { ok: true; map: SkillMap; placements: Placement[]; attempts: number } | { ok: true; skipped: true; attempts: number }
	| { ok: false; problems: string[]; attempts: number };

/** Drafts a map from the conversation so far, or a re-draw of `previous`; on a rejected reply, asks
 * once more. Placements that name no answered turn or no room on the map are dropped, never guessed. */
export async function draftMap(complete: Complete, exchanges: readonly Exchange[], previous?: SkillMap): Promise<Draft> {
	const prompt = mapPrompt(exchanges, previous);
	let problems: string[] = [];
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		const reply = await complete(attempt === 1 ? prompt
			: `${prompt}\n\nYour last reply was rejected: ${problems.join(' ')} Reply again with a corrected JSON object.`);
		const parsed = parseGrade(reply);
		if (parsed && typeof parsed === 'object' && (parsed as { skip?: unknown }).skip === true) return { ok: true, skipped: true, attempts: attempt };
		const { placements, ...input } = (parsed && typeof parsed === 'object' ? parsed : {}) as { placements?: unknown };
		const drawn = drawMap(parsed ? input : parsed, previous);
		if (drawn.ok) return { ok: true, map: drawn.value, placements: validPlacements(placements, drawn.value, exchanges.length), attempts: attempt };
		problems = parsed ? drawn.problems : ['The reply was not a JSON object.'];
	}
	return { ok: false, problems, attempts: 2 };
}

function validPlacements(placements: unknown, map: SkillMap, turns: number): Placement[] {
	if (!Array.isArray(placements)) return [];
	const rooms = new Set(map.rooms.map((room) => room.id));
	return placements.filter((item): item is Placement => typeof item === 'object' && item !== null
		&& Number.isInteger(item.turn) && item.turn >= 1 && item.turn <= turns && rooms.has(item.roomId)
		&& ['correct', 'partial', 'wrong'].includes(item.result))
		.map(({ turn, roomId, result }) => ({ turn, roomId, result }));
}
