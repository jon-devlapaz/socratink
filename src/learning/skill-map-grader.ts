import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { recordCheck, type Check, type RoomReveal, type SkillMap } from './skill-map.ts';

/** Judges one learner answer in its own model call, outside the tutor, so every answer gets a
 * judgment whether or not the tutor remembers to record one (#290 slice 2; the paid probe of a
 * tutor-called record_check recorded 1 answer in 15). Code validates the reply with recordCheck. */

export type Complete = (prompt: string) => Promise<string>;
export type GradeContext = {
	map: SkillMap; checks: readonly Check[]; reveals: readonly RoomReveal[];
	/** The tutor message the learner answered. */
	question: string; answer: string; submissionId: string; callId: string; turn: number; at: string;
};
export type Grade = { ok: true; check: Check; attempts: number } | { ok: false; problems: string[]; attempts: number };

export function graderPrompt(map: SkillMap, question: string, answer: string): string {
	const card = answer.startsWith(questionnaireAnswerPrefix);
	return `You grade one learner answer for a tutoring app. Reply with one JSON object and nothing else.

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
	let problems: string[] = [];
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		const reply = await complete(attempt === 1 ? prompt
			: `${prompt}\n\nYour last reply was rejected: ${problems.join(' ')} Reply again with a corrected JSON object.`);
		const parsed = parseGrade(reply);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			problems = ['The reply was not a JSON object.'];
			continue;
		}
		const judged = recordCheck({ ...parsed, response }, { map: context.map, checks: context.checks, reveals: context.reveals,
			submissionId: context.submissionId, callId: context.callId, turn: context.turn, at: context.at });
		if (judged.ok) return { ok: true, check: judged.value, attempts: attempt };
		problems = judged.problems;
	}
	return { ok: false, problems, attempts: 2 };
}
