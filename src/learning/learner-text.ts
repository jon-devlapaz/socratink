/** The one owner of what the learner may see of the tutor's text. Every past
 * leak was a rule added on one path and missed on the other: markers (#25),
 * reasoning in <think> tags (#117), tool names and reveal notes (#116, #136),
 * a literal "(no text)" (#131), prose answering a correction that asked
 * for no text (first live eval), and a present_question call written as JSON
 * text (#164), a question asked beside the card that already asks it
 * (#163), and a reply that opens on any tool input written as JSON text
 * (eval runs 45948005835, 45984402183), and a mark_reveal input written
 * after prose (eval run 48467513487), and an instruction after the question
 * (guard runs 2026-12-11 and 49041744584), and a line that reports a mark
 * (eval run 52032969239), and the tutor's judgment of the answer,
 * written to itself before its reply (prod, 2026-12-27). check:structure keeps these rules here. */

import { presentQuestionJson } from '../questionnaire.ts';
import { markRevealRetryBodies } from './mark-reveal.ts';
import { presentQuestionRetryBodies, withoutListedChoices } from './present-question.ts';

const noTextCorrections: readonly string[] = [markRevealRetryBodies.requested, markRevealRetryBodies.unmarked, presentQuestionRetryBodies.asText];
// A line that only says a mark was made, which the tutor writes after its own tool call (eval run 52032969239).
const markStatusLine = /(?:^|\n+)[ \t]*[*_]*(?:[([](?:hint|reveal|worked example|partial(?: answer)?|full answer) (?:recorded|marked)\.?[)\]]?|reveal recorded\.)[*_]*[ \t]*(?=\n|$)/giu;
// Splits after the blank lines, so what is kept stays as written: a code example keeps its indentation.
const paragraphStart = /(?<=\n[ \t]*\n)(?![ \t]*\n)/u;
// Spaces and formatting may stand between the words. "The learners" is a lesson.
const namesLearner = /The[\s*_]+learner(?!\p{L})/u;
const partialNamesLearner = /T(?:h(?:e(?:[\s*_]+(?:l(?:e(?:a(?:r(?:n(?:e(?:r)?)?)?)?)?)?)?)?)?)?$/u;
/** Sent once when a finished reply is only that note, so the learner is not left with an empty one. */
export const tutorNoteRetryBody = 'Your reply was a note to yourself about the learner\'s answer, so the learner saw none of it. Write your reply to them now, speaking to them. If it gives help that you have not marked, call mark_reveal first.';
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

/** What the page may have shown of raw model text at any moment while it arrived. A closing tag with no opening one turns the words
 * before it into reasoning, but they had shown by then, so here they stay, in the paragraph they were in. Credit reads this; the learner never does. */
export function everShownText(raw: string): string {
	return learnerVisibleText(raw.replace(/<think>[\s\S]*?(?:<\/think>|$)/gu, '').replaceAll(thinkClose, ' '));
}

/** A reply to an answer that the tutor held against a written key (step.ts holdsKey), without the tutor's notes to itself
 * (prod, 2026-12-27: one held the missing idea). There the tutor speaks to the learner as "you", so a paragraph as written that
 * says "The learner" anywhere is about them, and goes whole. The caller's step decides that this is such a reply. No judging word
 * does, and neither does what the learner would see before those words: each of those rules let some notes through (Astra's
 * audits of PRs 704, 709 and 710). The cost is a real paragraph lost when it says those words.
 * While the reply arrives (`arriving`), it stops at those words and the rest waits for the settled reply, because the live stream
 * can never take shown text back. A reply that is only a note is empty, and the tutor is asked for the reply (extension.ts). */
export function withoutTutorNote(raw: string, arriving = false): string {
	if (arriving) return raw.slice(0, (namesLearner.exec(raw) ?? partialNamesLearner.exec(raw))?.index);
	if (!namesLearner.test(raw)) return raw;
	return raw.replace(/\r\n?/gu, '\n').split(paragraphStart).filter((paragraph) => !namesLearner.test(paragraph)).join('').trimEnd();
}

/** Whether a reply opened with a paragraph that `withoutTutorNote` cuts, so its next paragraph is not the opening feedback (seen-help.ts). */
export function opensOnTutorNote(raw: string): boolean {
	return namesLearner.test(raw.trimStart().replace(/\r\n?/gu, '\n').split(paragraphStart)[0] ?? '');
}

/** Whether all that a finished reply says is the tutor's note to itself, whatever else in it the learner never sees. */
export function onlyTutorNote(raw: string): boolean {
	const { text } = splitReasoning(raw);
	const rest = withoutTutorNote(text);
	return rest !== text && !learnerVisibleText(rest).trim();
}

/** What the learner may see of reply text, complete or still arriving. A half
 * arrived leading marker shows nothing, and a reveal note never takes the
 * question with it. */
export function learnerVisibleText(text: string): string {
	const own = splitReasoning(text).text.replace(leadingMarkers, '');
	const unmarked = own.replace(markStatusLine, '');
	const visible = withoutToolCallJson(unmarked === own ? own : unmarked.trim());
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

/** The learner may not have read their page, and the tutor may not have taught the goal yet, so the frame asks for a try and
 * not for a memory (recorded first visit, 2026-12-26). A later check shows the same question and says "from memory" around it. */
const bestTry = 'Give it your best try, in your own words: ';
/** The frame in maps and replies stored before that. */
const fromMemory = 'Write it from memory, in your own words: ';

/** How a goal the learner typed may say what they want before its subject: "I want to", "I'm trying to", "help me", then "be able to". */
const wantsTo = String.raw`(?:(?:i\s+(?:really\s+)?(?:want|need|would\s+like|'d\s+like|wanna)\s+to|i'?m\s+trying\s+to|i\s+am\s+trying\s+to|(?:can\s+you\s+|please\s+)?help\s+me)\s+(?:be\s+able\s+to\s+)?)`;
/** A question word that opens a clause ("why a cell shrinks"), not a question put straight ("why does a cell shrink" or "Why?"), which keeps its words. */
const question = String.raw`(?:why|how|what|when|where|which|who|whether)(?=\s+(?!(?:do|does|did|is|are|was|were|can|could|would|will|should|has|have|had)\b)\w)`;
/** Words that give way to "Explain": "understand" or "explain" with or without that lead, and "get" or "know" only before a question word,
 * so "I want to get better at chess" keeps its words. */
const explainLead = new RegExp(String.raw`^(?:${wantsTo}?(?:understand|explain|grasp)\s+|${wantsTo}(?:get|know|see|learn|figure\s+out)\s+(?=${question})|(?=${question}))`, 'iu');
const opensOnQuestion = new RegExp(`^${question}`, 'iu');

/** The written question of a room drawn from the learner's own goal: the goal's words in one fixed frame. The map stores the result.
 * A typed goal often says what the learner wants ("I want to get why a cell shrinks"), which reads oddly as a task, so those words give
 * way to "Explain" (Jon's dogfood, 2027-01-02). Words that open any other way are kept as they are. */
export const explainQuestion = (goal: string) => {
	const words = goal.trim().replace(/[.?!\s]+$/u, '');
	const lead = words.replace(/[\u2018\u2019]/gu, "'").match(explainLead);
	if (!lead) return `${bestTry}${words}.`;
	const subject = words.slice(lead[0].length);
	return `${bestTry}Explain ${opensOnQuestion.test(subject) ? subject[0]!.toLowerCase() + subject.slice(1) : subject}.`;
};

/** A reply, or its last paragraph, that ends on that question. It closes with a full stop, so the page knows it by its frame. */
export const endsOnExplain = (text: string) => {
	const last = text.trimEnd().split(/\n\s*\n/u).at(-1)!;
	return last.startsWith(bestTry) || last.startsWith(fromMemory);
};
