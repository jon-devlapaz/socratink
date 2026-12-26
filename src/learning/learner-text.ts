/** The one owner of what the learner may see of the tutor's text. Every past
 * leak was a rule added on one path and missed on the other: markers (#25),
 * reasoning in <think> tags (#117), tool names and reveal notes (#116, #136),
 * a literal "(no text)" (#131), prose answering a correction that asked
 * for no text (first live eval), and a present_question call written as JSON
 * text (#164), a question asked beside the card that already asks it
 * (#163), and a reply that opens on any tool input written as JSON text
 * (eval runs 45948005835, 45984402183), and a mark_reveal input written
 * after prose (eval run 48467513487), and an instruction after the question
 * (guard runs 2026-12-11 and 49041744584). check:structure keeps these rules here. */

import { presentQuestionJson } from '../questionnaire.ts';
import { markRevealRetryBodies } from './mark-reveal.ts';
import { presentQuestionRetryBodies, withoutListedChoices } from './present-question.ts';

const noTextCorrections: readonly string[] = [markRevealRetryBodies.requested, markRevealRetryBodies.unmarked, presentQuestionRetryBodies.asText];
const leadingMarkers = /^(?:«[A-Z][A-Z0-9_]*»\s*)+/u;
const partialLeadingMarker = /^«(?:[A-Z][A-Z0-9_]*)?$/u;
const internalToolName = /\b(?:mark_reveal|present_question)\b/u;
const revealNote = /\b(?:no reveal|no answer (?:shown|given|revealed)|answer (?:withheld|not shown|not revealed)|(?:not|without) (?:showing|revealing|giving) (?:you )?the answer|withholding the answer)\b/iu;
// Text still arriving holds back a trailing "{" that may yet open a
// present_question input.
const partialToolCallJson = /\{\s*(?:"(?:p(?:r(?:o(?:m(?:p(?:t)?)?)?)?)?|c(?:h(?:o(?:i(?:c(?:e(?:s)?)?)?)?)?)?|r(?:e(?:a(?:s(?:o(?:n(?:i(?:n(?:g)?)?)?)?)?)?)?)?)?(?:"\s*)?)?$/u;
// The tutor's prose never opens on a JSON object, so one there is a tool input
// written as text, whatever its keys: {"target":...} or a broken {"note":...}.
const leadingJsonObject = /^\s*\{\s*(?:"|$)/u;
// A mark_reveal input written after prose (paired eval run 48467513487). Only a
// reveal kind as the value, so a code example with its own "kind" key stays.
const markRevealJson = /\{\s*"kind"\s*:\s*"(?:hint|worked_example|partial|full_answer)"/u;
const markRevealJsonStarts = ['hint', 'worked_example', 'partial', 'full_answer'].map((kind) => `{"kind":"${kind}"`);
const thinkOpen = '<think>';
const thinkClose = '</think>';
const partialThinkOpen = /<(?:t(?:h(?:i(?:n(?:k)?)?)?)?)?$/u;

/** Splits raw model text into reply text and the reasoning a provider sent
 * inline in <think> tags, closed, unbalanced or unclosed. Text still arriving
 * holds back what may yet turn hidden: a half tag, or a half "(no text)",
 * because the live stream only appends and can never take shown text back. */
export function splitReasoning(raw: string): { text: string; reasoning: string } {
	const closed = raw.lastIndexOf(thinkClose);
	let text = closed < 0 ? raw : raw.slice(closed + thinkClose.length);
	let reasoning = closed < 0 ? '' : raw.slice(0, closed);
	const open = text.indexOf(thinkOpen);
	if (open >= 0) { reasoning += text.slice(open); text = text.slice(0, open); }
	if (closed >= 0 || open >= 0) text = text.trim();
	text = text.replace(partialThinkOpen, '');
	const trimmed = text.trim();
	if (trimmed && '(no text)'.startsWith(trimmed.toLowerCase())) text = '';
	return { text, reasoning: reasoning.replaceAll(thinkOpen, '').replaceAll(thinkClose, '').trim() };
}

/** What the learner may see of reply text, complete or still arriving. A half
 * arrived leading marker shows nothing, and a reveal note never takes the
 * question with it. */
export function learnerVisibleText(text: string): string {
	const visible = withoutToolCallJson(splitReasoning(text).text.replace(leadingMarkers, ''));
	if (partialLeadingMarker.test(visible)) return '';
	if (!internalToolName.test(visible) && !revealNote.test(visible)) return visible;
	return visible
		.replace(/[ \t]*\((?:[^()]|\([^()]*\))*(?:\)|$)/gu,
			(part) => internalToolName.test(part) || revealNote.test(part) ? '' : part)
		.replace(/[^.!?\n]+(?:[.!?]+|$)/gu,
			(sentence) => internalToolName.test(sentence)
				|| (revealNote.test(sentence) && !sentence.trimEnd().endsWith('?')) ? '' : sentence)
		.trim();
}

const hintSentences = new Intl.Segmenter('en', { granularity: 'sentence' });

/** The card stays beside the hint and is that turn's one question, so the
 * hint shows only the clue before any question, without a leading "Hint:".
 * A hint that is only one guiding question keeps it, so the learner still
 * gets a clue. */
export function cardHintText(text: string, cardPrompt: string): string {
	// Work on a same-length copy. Punctuation in code and quoted examples
	// belongs to the clue. All text shown to the learner comes from the original.
	const punctuation = text
		.replace(/(`+)[\s\S]*?\1/gu, code => code.replace(/[.!?。！？]/gu, 'x'))
		.replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|(?<!\w)'[^'\n]+'(?!\w)/gu, quote => quote.replace(/[?？]/gu, 'x'))
		.replace(/([.!?。！？])([*_]+)(?=\s|$)/gu, (_, end: string, emphasis: string) => ' '.repeat(emphasis.length) + end);
	const prompt = cardPrompt.trim();
	let skipUntil = 0;
	let clue = '';
	let firstQuestion = -1;
	for (const { index, segment } of hintSentences.segment(punctuation)) {
		if (index < skipUntil) continue;
		const original = text.slice(index, index + segment.length);
		const sentence = original.trim();
		if (sentence.replace(/^(\*{1,3}|_{1,3})(.+)\1$/su, '$2') === prompt) continue;
		const candidate = prompt.startsWith(sentence) ? sentence : sentence.replace(/^[^:\n]+:[*_]*\s+/u, '');
		const start = index + original.lastIndexOf(candidate);
		if (candidate && prompt.startsWith(candidate) && text.startsWith(prompt, start) && /^(?:\s|$)/u.test(text.slice(start + prompt.length))) {
			skipUntil = start + prompt.length;
			continue;
		}
		if (/[?？]/u.test(segment)) {
			// After a clue, any question ends the hint: the card asks the question.
			if (firstQuestion < 0 && clue.trim()) break;
			if (firstQuestion >= 0) { clue = clue.slice(0, firstQuestion); break; }
			firstQuestion = clue.length;
		}
		clue += original;
	}
	// The reply already carries the hint label.
	const trimmed = clue.trim().replace(/^[*_]{0,2}hint[*_]{0,2}\s*:\s*[*_]{0,2}\s*/iu, '')
		.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
	return /^([-*_])(?:\s*\1){2,}$/u.test(trimmed) ? '' : trimmed;
}

/** Text beside a tutor's question card, without the questions it ends on.
 * The card is that turn's one question, so a question in the text asks it
 * twice (#163). A lead-in such as "**Question:**" goes with its question.
 * Feedback and hints before the question stay. */
export function withoutQuestionBesideCard(text: string): string {
	const question = endingQuestion;
	const leadIn = /[^\n.!?]*:[*_]*$/u;
	const before = text.trimEnd();
	// "What happens to the molecules? Let me start with the first question:" asks
	// beside the card too: the lead-in only points at the card.
	const pointing = before.replace(leadIn, '').trimEnd();
	let visible = pointing !== before && question.test(pointing) ? pointing : before;
	// Choices listed in text belong on the card too, as does the question they follow.
	for (let previous = ''; previous !== visible;) {
		previous = visible;
		while (question.test(visible)) {
			let start = 0;
			for (const match of visible.matchAll(/[.!?]["'”’)*_]*[ \t]+|\n/gu)) start = match.index + match[0].length;
			visible = visible.slice(0, start).trimEnd();
		}
		visible = withoutListedChoices(visible);
	}
	return visible === before ? visible : visible.replace(leadIn, '').trimEnd();
}

const endingQuestion = /\?["'”’)*_]*$/u;

/** True when the learner would see the text end on its question, after a
 * trailing instruction moves before it. The turn has then asked its one question. */
export function endsOnQuestion(text: string): boolean {
	return endingQuestion.test(instructionBeforeQuestion(learnerVisibleText(text)).trimEnd());
}

const spoken = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’]\p{L}+)*|[-+−/<>=%]/gu) ?? [];
const joining = new Set(['and', 'but', 'so', 'then', 'though', 'however', 'also', 'here', 'well']);
const denials = (words: readonly string[]): number => words.filter((word) => /^(?:not?|never|cannot)$|n['’]t$/u.test(word)).length;

/** True when `next` only says `shown` again: the same words in the same order, bar a turned phrase or a joining word.
 * Any new word, number or sign, or a "not" that came or went, may be a correction, so that text is not a repeat.
 * `writing`: `next` is still being written, so its last word may be half a word and does not count yet. */
export function saysAgain(shown: string, next: string, writing = false): boolean {
	const [before, after] = [spoken(shown), spoken(writing ? next.replace(/\S+$/u, '') : next)];
	if (!before.length || !after.length) return writing && before.length > 0;
	if (after.every((word, at) => word === before[at])) return true;
	const left = new Map<string, number>();
	for (const word of before) left.set(word, (left.get(word) ?? 0) + 1);
	for (const word of after) {
		const count = left.get(word) ?? 0;
		if (!count && !joining.has(word)) return false;
		left.set(word, count - 1);
	}
	const runs = (words: readonly string[]) => words.slice(2).map((word, at) => `${words[at]} ${words[at + 1]} ${word}`);
	const known = new Set(runs(before));
	const same = runs(after).filter((run) => known.has(run)).length;
	return after.length >= 8 && same >= 0.7 * (after.length - 2) && denials(before.slice(0, after.length + 2)) <= denials(after);
}

// Instructions a tutor tacks on after its question: "Explain your prediction.",
// "Show how you found it.", "Guessing is fine." The policy puts them before it.
const instructionStart = /^[*_(]*(?:explain|show|tell|describe|walk|take|give|think|try|use|say|write|justify|include|name|predict|guess|answer|pick|choose|share|focus|look|start|consider|remember|keep|be|explica|muestra|di|describe|piensa|intenta|usa|justifica|elige|escribe|cuéntame|dime)\b/iu;
const permissionNote = /\b(?:is|are) (?:fine|ok(?:ay)?|enough|welcome)\b|\b(?:está bien|basta)\b/iu;

/** A settled reply that puts a short instruction after its question shows the
 * instruction before the question instead, so the learner's last line is the
 * question (ends-on-question, #163). Text after the question that is not a
 * short instruction stays where it is. */
export function instructionBeforeQuestion(text: string): string {
	const last = /\?["'”’)*_]*(?=[^?]*$)/u.exec(text);
	if (!last) return text;
	const head = text.slice(0, last.index + last[0].length);
	const tail = text.slice(head.length).trim();
	if (!tail || tail.length > 120 || /[`\n#>|]|^\s*(?:[-+]|\d+[.)])\s/u.test(tail)) return text;
	const sentences = tail.match(/[^.!]+[.!]*/gu)?.map((sentence) => sentence.trim()).filter(Boolean) ?? [];
	if (!sentences.length || sentences.length > 2 || tail.split(/\s+/u).length > 15
		|| !sentences.every((sentence) => instructionStart.test(sentence) || permissionNote.test(sentence))) return text;
	let start = 0;
	for (const match of head.slice(0, last.index).matchAll(/[.!?]["'”’)*_]*[ \t]+|\n/gu)) start = match.index + match[0].length;
	return `${head.slice(0, start)}${tail} ${head.slice(start).trimStart()}`;
}

/** Whether a correction told the tutor to write no text. Whatever text it
 * writes after one is addressed to the correction, never to the learner. */
export function asksForNoText(correction: string): boolean {
	return noTextCorrections.includes(correction);
}

function withoutToolCallJson(text: string): string {
	let visible = text;
	while (leadingJsonObject.test(visible)) {
		const end = objectEnd(visible, visible.indexOf('{'));
		visible = end < 0 ? '' : visible.slice(end).trim();
	}
	for (const pattern of [presentQuestionJson, markRevealJson]) {
		for (let at = firstOutsideFence(visible, pattern); at >= 0; at = firstOutsideFence(visible, pattern)) {
			const end = objectEnd(visible, at);
			visible = (visible.slice(0, at) + (end < 0 ? '' : visible.slice(end).replace(/^[ \t]+/u, ''))).trim();
		}
	}
	// Text still arriving holds back a trailing start of a mark_reveal input.
	const open = visible.lastIndexOf('{');
	const tail = open < 0 ? '' : visible.slice(open).replace(/\s+/gu, '');
	if (tail.length > 2 && markRevealJsonStarts.some((start) => start.startsWith(tail))) visible = visible.slice(0, open).trim();
	return visible.replace(partialToolCallJson, '');
}

/** True when the tutor wrote a tool input as reply text, which the learner never sees.
 * The server counts these, because the filter hides them from the eval as well. */
export function hidesToolCallJson(text: string): boolean {
	const reply = splitReasoning(text).text.trim();
	return withoutToolCallJson(reply) !== reply;
}

/** Where `pattern` first matches outside a fenced code block, or -1. A JSON
 * example the tutor shows in a fence is lesson content, not a tool input. */
function firstOutsideFence(text: string, pattern: RegExp): number {
	const fences = [...text.matchAll(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gmu)]
		.map((fence) => [fence.index, fence.index + fence[0].length] as const);
	const global = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`);
	for (const match of text.matchAll(global)) {
		if (!fences.some(([start, end]) => match.index >= start && match.index < end)) return match.index;
	}
	return -1;
}

/** The index after the JSON object that opens at `start`, or -1 while it is unclosed. */
function objectEnd(text: string, start: number): number {
	let depth = 0;
	let inString = false;
	for (let index = start; index < text.length; index += 1) {
		const char = text[index];
		if (inString) {
			if (char === '\\') index += 1;
			else if (char === '"') inString = false;
		} else if (char === '"') inString = true;
		else if (char === '{' || char === '[') depth += 1;
		else if ((char === '}' || char === ']') && (depth -= 1) === 0) return index + 1;
	}
	return -1;
}

/** The fixed words Socratink shows when a room's written questions ran out (step.ts adds them under the last reply).
 * The test ended, not the tutor: the learner can go on in the room, and nothing after these words is graded. */
export const roomDoneLine = 'That was the last written question for now. I\'m still here. Ask me about this room. Your replies here won\'t be graded.';

/** Shown above a question the tutor asks after the written questions ran out, so it is not taken for a counted one. */
export const practiceLabel = 'Practice · Not graded';
/** Under the tutor's help on a later check, above the same question: an answer after help is never the learner's own work. */
export const laterHelpLine = 'You can still answer. This try will count as practice.';

/** A reply that ends on those words: the room has no question left to answer. */
export const endsRoom = (text: string) => text.trimEnd().endsWith(roomDoneLine);

/** The words above the first written question of a typed topic's room (step.ts withWrittenEnding): code owns that opening whole. */
export const typedStartLead = 'Let\'s start with one question to see where you stand.';

const fromMemory = 'Write it from memory, in your own words: ';

/** The written question of a room drawn from the learner's own goal: the goal's words in one fixed frame. The map stores the result. */
export const explainQuestion = (goal: string) => `${fromMemory}${goal.trim().replace(/[.?!\s]+$/u, '')}.`;

/** A reply, or its last paragraph, that ends on that question. It closes with a full stop, so the page knows it by its frame. */
export const endsOnExplain = (text: string) => text.trimEnd().split(/\n\s*\n/u).at(-1)!.startsWith(fromMemory);
