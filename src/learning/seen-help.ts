/** Whether code itself saw help before an answer, apart from the grader's `aided` and the tutor's own
 * reveal marks, both model judgments. The north star needs "unaided" that no model decides, so this
 * is stored beside them and compared before anything relies on it. */

const withoutFences = (text: string) => text.replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '');

/** Words of statement in a reply: fenced blocks (such as the skill map), inline code, quotes and questions left out. */
export function statementWords(text: string): number {
	const prose = withoutFences(text)
		.replace(/`[^`\n]*`/g, '')
		.split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
	return prose.replace(/[^.!?\n]*\?+/g, ' ').split(/\s+/).filter(Boolean).length;
}

// Hand read of 140 replies from paid eval runs (2026-12-02): at 60 statement words a reply was teaching
// 6 times in 7, and the tutor had marked only 13 of 52 teaching replies.
const teachingWords = 60;

/** The question the learner answered carried help: it was marked as a reveal, or it explained at length.
 * When the answer before it was graded right, the reply's opening paragraph is feedback on that answer:
 * confirming what the learner got right is not help, so its words are not counted. A correction is help
 * (PEDAGOGY.md rules 5 and 6), so after any other grade every word counts. A reply of one paragraph counts in full. */
export function sawHelp(question: { text: string; revealed: boolean; afterRight?: boolean }): boolean {
	return question.revealed || teachingWordsIn(question) >= teachingWords;
}

/** The statement words `sawHelp` counted in a question, so a trace can say why an answer was stored as seen-help. */
export function teachingWordsIn(question: { text: string; afterRight?: boolean }): number {
	return statementWords(question.afterRight ? withoutFeedback(question.text) : question.text);
}

/** A message that only asks for the map. Its reply should only point to it, but may teach all the same. */
export const asksForMap = (text: string) => /^\W*(?:(?:open|show|see|go to|back to)\s+)?(?:(?:my|the|your)\s+)?map(?:\s+please)?\W*$/iu.test(text);

const pointingWords = new Set(('the a an this that it its s ll is are at on in of to by from for with and up there here top above corner '
	+ 'your my you i can will just yes sure ok okay course please map maps room name title screen page menu button link '
	+ 'tap click press select choose use find see open opens show shows view any time anytime whenever want like ready').split(' '));

/** Whether a reply only says where the map is. Every word outside a fenced block must be a plain pointing word or part
 * of `known`, the words the learner had already (the room's name, the question code shows again), so one word
 * about the subject is enough to say no. */
export function onlyPointsToMap(text: string, known: readonly string[]): boolean {
	const words = (part: string) => ` ${(part.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')} `;
	const rest = known.map(words).filter((part) => part.trim()).reduce((left, part) => left.replaceAll(part, ' '), words(withoutFences(text)));
	return rest.split(' ').every((word) => !word || pointingWords.has(word));
}

function withoutFeedback(text: string): string {
	const [first = '', ...rest] = text.trim().split(/\n[ \t]*\n/);
	return rest.length > 0 && !/^ {0,3}(```|~~~)/.test(first) ? rest.join('\n\n') : text;
}
