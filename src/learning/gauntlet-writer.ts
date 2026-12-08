import type { ListenerContent } from './gauntlet-content.ts';
import { listeners } from './gauntlet.ts';
import type { Complete } from './skill-map-grader.ts';

/** A gauntlet in any map room (Jon 2026-12-08, plan v2 in experiments/2026-12-08-voice-gauntlet.md Amendment 3).
 * The model writes one listener at a time, when that listener first asks, in the same shape as the hand-written
 * topics (gauntlet-content.ts). It is grounded in the room's own lesson and key ideas when the map is from the
 * library, so the questions ask about what was taught. Code checks the shape; the grader checks answers. */

/** What the writer knows of a room. `lesson` and `keyIdeas` come from a library map; a tutor-drawn room has neither. */
export type RoomBrief = { topic: string; title: string; canDo: string; lesson?: string; keyIdeas?: readonly string[] };

/** Who asks and how, by listener index (gauntlet.ts `listeners`). Code names the listener; the model never does. */
export const listenerNames = ['A child', 'A friend', 'A student', 'A colleague', 'An expert'] as const;
const listenerAsks: Record<(typeof listeners)[number]['kind'], string> = {
	recall: 'A child asks what the idea is. Plain words, one short question. The learner must state it.',
	explain: 'A friend asks why or how it works. The learner must explain the mechanism, not just name it.',
	apply: 'A student gives a small, concrete new case and asks the learner to apply the idea or predict what happens.',
	defend: 'A colleague disagrees, stating a common, plausible mistake as their own view. The learner must defend the idea.',
	teach_back: 'An expert asks the learner to teach the idea in under a minute and to say where it gets hard or breaks.',
};

const limits = { text: 300, point: 160, misconception: 160, teach: 400 } as const;

export function listenerPrompt(brief: RoomBrief, listener: number): string {
	const kind = listeners[listener]!.kind;
	const grounding = [
		brief.lesson && `The lesson the learner was taught: ${JSON.stringify(brief.lesson)}`,
		brief.keyIdeas?.length && `Key ideas the room checks: ${JSON.stringify(brief.keyIdeas)}`,
	].filter(Boolean).join('\n');
	return `You write one question for an explain-back exercise. A learner explains one idea to five listeners in turn; you write listener ${listener + 1} of 5.

Map topic: ${JSON.stringify(brief.topic)}
Room: ${JSON.stringify(brief.title)}
The learner can: ${JSON.stringify(brief.canDo)}
${grounding}

This listener: ${listenerAsks[kind]}

Rules:
- Ask only about this room's idea${grounding ? ', and only what the lesson and key ideas above state' : ', at the level of what the learner can do'}. No trivia, names or dates.
- Key points: 1 or 2 short statements a right answer must make. ${grounding ? 'Each must be stated in the lesson or key ideas above, in plain words; never a fact, step or term they do not give.' : 'Each must follow from what the learner can do; never a specific fact, step or term.'} A learner who knows the idea but words it differently must still meet every point.
- The misconception is one real, common mistake about this idea.
- Teach: two or three plain sentences that give the full answer, for after a miss.
- Again: a new question from another angle on the same idea, with its own 1 or 2 key points under the same rule.
- Plain words. Questions under 60 words. No markdown.

Reply with JSON only:
{"ask":{"text":"...","points":["..."]},"misconception":"...","teach":"...","again":{"text":"...","points":["..."]}}`;
}

/** The listener's content from the model's reply, or undefined when the shape or a length is wrong. */
export function parseListener(reply: string, listener: number): ListenerContent | undefined {
	const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
	let value: unknown;
	try { value = JSON.parse(json); } catch { return undefined; }
	const text = (field: unknown, max: number) => typeof field === 'string' && field.trim() !== '' && field.length <= max ? field.trim() : undefined;
	const question = (field: unknown) => {
		if (!field || typeof field !== 'object') return undefined;
		const { text: asked, points } = field as { text?: unknown; points?: unknown };
		const words = text(asked, limits.text);
		if (!words || !Array.isArray(points) || points.length < 1 || points.length > 2) return undefined;
		const kept = points.map((point) => text(point, limits.point));
		return kept.every(Boolean) ? { text: words, points: kept as string[] } : undefined;
	};
	const raw = value as { ask?: unknown; misconception?: unknown; teach?: unknown; again?: unknown } | null;
	if (!raw || typeof raw !== 'object') return undefined;
	const ask = question(raw.ask);
	const again = question(raw.again);
	const misconception = text(raw.misconception, limits.misconception);
	const teach = text(raw.teach, limits.teach);
	const who = listenerNames[listener];
	if (!ask || !again || !misconception || !teach || !who) return undefined;
	return { who, ask, misconception, teach, again };
}

/** Writes one listener for a room. Two tries at a valid shape; undefined when neither parses. */
export async function writeListener(complete: Complete, brief: RoomBrief, listener: number): Promise<ListenerContent | undefined> {
	if (!listeners[listener]) return undefined;
	const prompt = listenerPrompt(brief, listener);
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		const content = parseListener(await complete(prompt), listener);
		if (content) return content;
	}
	return undefined;
}
